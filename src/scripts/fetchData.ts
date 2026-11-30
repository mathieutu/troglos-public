import UniqueSlugger, { slug as simpleSlug } from 'github-slugger'

import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { dirname, resolve } from 'node:path'
import type { Place, Tag, TripReport } from '@/data/trips'

export const SPORTS = {
  cave: 'Spéléologie',
  canyon: 'Canyonisme',
} satisfies Record<TripReport['placeType'], string>

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const fetchTripsFromApi = async (): Promise<Record<string, any>[]> => {
  if (!process.env.APP_TROGLOS_API_URL || !process.env.APP_TROGLOS_API_KEY) {
    throw new Error('Missing APP_TROGLOS_API_URL or APP_TROGLOS_API_KEY environment variables')
  }

  return fetch(`${process.env.APP_TROGLOS_API_URL}/trip-reports`, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.APP_TROGLOS_API_KEY}`,
    },
  }).then((res) => {
    if (!res.ok) {
      throw new Error(`Error fetching trip reports: ${res.statusText}`)
    }

    return res.json()
  })
}

const normalize = (str: string) =>
  str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const formateDateIso = (date: Date | string): string =>
  new Date(date)
    .toLocaleDateString('fr', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    .replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1')

const uniqBy = <T, K>(array: T[], keyFn: (item: T) => K): T[] => {
  const seen = new Set<K>()
  return array.filter((item) => {
    const key = keyFn(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const computeTripsAndTags = (rawTrips: Record<string, any>[]): [TripReport[], Tag[]] => {
  const tripSlugger = new UniqueSlugger()

  const toTag = (title: string) => {
    const slug = simpleSlug(normalize(title))
    return { title, slug }
  }

  const trips = rawTrips
    .map((trip) => {
      const places: Place[] = trip.places?.length ? trip.places : [trip.place]
      const names = places.map(({ name }) => name)
      const title = names.join(' → ')

      return {
        ...trip,
        places,
        tags: uniqBy(
          [
            toTag(SPORTS[trip.placeType as TripReport['placeType']]),
            toTag(trip.tripType),
            ...places.map(({ county }) => toTag(county.replace(/\s(.*)/, ''))),
          ],
          (tag) => tag.slug
        ),
        title,
        slug: tripSlugger.slug(`${formateDateIso(trip.tripDate)} ${normalize(names.join(' '))}`),
      } as TripReport
    })
    .toSorted((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())

  const tags: Tag[] = Object.values(
    trips
      .flatMap(({ tags }) => tags)
      .reduce(
        (acc, { slug, title }) => ({
          ...acc,
          [slug]: { title, slug, count: (acc[slug]?.count || 0) + 1 },
        }),
        {} as Record<string, Tag>
      )
  ).toSorted((a, b) => b.count - a.count)

  return [trips, tags]
}

const [trips, tags] = computeTripsAndTags(await fetchTripsFromApi())

const dataPath = (relativePath: string) =>
  resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', relativePath)

await Promise.all([
  fs.writeFile(dataPath('trips/list.json'), JSON.stringify(trips), 'utf-8'),
  fs.writeFile(dataPath('trips/tags.json'), JSON.stringify(tags), 'utf-8'),
])
console.log(`Fetched ${trips.length} trips and saved to ${dataPath('trips')}`)
