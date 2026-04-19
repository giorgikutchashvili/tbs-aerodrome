import { stands } from '../data/stands'
import { airlines } from '../data/airlines'
import { aircraftTypes } from '../data/aircraftTypes'
import { flights } from '../data/flights'
import {
  seedStands, seedAirlines, seedAircraftTypes, seedFlights,
  seedSettings, isSeeded,
} from './firestore'

/**
 * Check if Firestore already has data.
 * Returns true if stands collection is non-empty.
 */
export async function checkIfSeeded() {
  return await isSeeded()
}

/**
 * Seeds all initial data to Firestore.
 * @param {function} onProgress - Callback with status string
 * @param {boolean} force - If true, overwrite existing data
 * @returns {{ success, message, counts }}
 */
export async function seedDatabase(onProgress, force = false) {
  try {
    if (!force) {
      const alreadySeeded = await isSeeded()
      if (alreadySeeded) {
        return {
          success: false,
          alreadySeeded: true,
          message: 'Database already seeded. Reseed will overwrite all data.',
        }
      }
    }

    // ── 1. Stands (57) ──
    onProgress?.(`Seeding ${stands.length} stands...`)
    await seedStands(stands)

    // ── 2. Airlines (30) ──
    onProgress?.(`Seeding ${airlines.length} airlines...`)
    await seedAirlines(airlines)

    // ── 3. Aircraft types (${aircraftTypes.length}) ──
    onProgress?.(`Seeding ${aircraftTypes.length} aircraft types...`)
    await seedAircraftTypes(aircraftTypes)

    // ── 4. Flights ──
    onProgress?.(`Seeding ${flights.length} flights...`)
    await seedFlights(flights)

    // ── 5. Map settings ──
    onProgress?.('Seeding map settings...')
    await seedSettings({
      zoom: 1,
      opacity: 1,
      cardSize: 42,
      locked: false,
    })

    onProgress?.('Done!')
    return {
      success: true,
      message: 'Database seeded successfully!',
      counts: {
        stands: stands.length,
        airlines: airlines.length,
        aircraftTypes: aircraftTypes.length,
        flights: flights.length,
      },
    }
  } catch (err) {
    console.error('Seed error:', err)
    return { success: false, message: `Seed failed: ${err.message}` }
  }
}
