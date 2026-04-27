import type { AttendeeStatus, CalendarEvent } from '../../../shared/types'

/**
 * Returns the user's RSVP status for the given event, or null if we can't
 * determine it (no email configured, or the user is not listed as an attendee
 * and not the organizer).
 *
 * Organizers don't RSVP to their own events, so if `userEmail` matches the
 * organizer we treat that as "accepted".
 */
export function userRsvpStatus(
  event: CalendarEvent,
  userEmail: string | null
): AttendeeStatus | null {
  if (!userEmail) return null
  const lower = userEmail.trim().toLowerCase()
  if (!lower) return null
  if (event.organizer?.email?.toLowerCase() === lower) return 'accepted'
  const match = event.attendees?.find((a) => a.email?.toLowerCase() === lower)
  return match?.status ?? null
}

/**
 * Maps an RSVP status to a coarser visual key used by the per-component CSS
 * Modules. We collapse "accepted" (and missing/unmatched) to null because the
 * default styling already covers that case — we only need an extra class when
 * we want to deviate from the normal look.
 */
export type RsvpVisual = 'declined' | 'tentative' | 'pending' | null

export function rsvpVisual(status: AttendeeStatus | null): RsvpVisual {
  if (status === 'declined') return 'declined'
  if (status === 'tentative') return 'tentative'
  if (status === 'needs-action') return 'pending'
  return null
}

/**
 * Human-readable label for the user's RSVP, suitable for a "Your RSVP" badge.
 * Returns null when we can't determine the status (so callers can omit the badge).
 */
export function rsvpBadgeLabel(status: AttendeeStatus | null): string | null {
  switch (status) {
    case 'accepted':
      return 'Going'
    case 'tentative':
      return 'Maybe'
    case 'declined':
      return 'Declined'
    case 'needs-action':
      return 'Not responded'
    default:
      return null
  }
}
