import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import './participant.css'

const DESCRIPTION_LIMIT = 500
const NAME_LIMIT = 30

type OrbitMatch = {
  id: string
  name: string
  building: string
  similarity: number
  contact: string | null
}

type OrbitResponse = {
  builderId: string
  matches: OrbitMatch[]
}

type ProjectDraft = {
  description: string
  sourceUrl: string
}

type ParticipantPageProps = {
  supabase: SupabaseClient
}

async function getAccessToken(supabase: SupabaseClient) {
  const { data: current, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (current.session) return current.session.access_token

  const { data, error } = await supabase.auth.signInAnonymously()
  if (error) throw error
  if (!data.session) throw new Error('Missing Orbit session')
  return data.session.access_token
}

function MatchCard({ match }: { match: OrbitMatch }) {
  const descriptionId = useId()
  const description = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useEffect(() => {
    const element = description.current
    if (!element || expanded) return

    const measure = () => setOverflows(element.scrollHeight > element.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded, match.building])

  return (
    <li className="orbit-participant__match">
      <h3>{match.name}</h3>
      <p
        id={descriptionId}
        ref={description}
        className={expanded ? 'orbit-participant__description' : 'orbit-participant__description orbit-participant__description--clamped'}
      >
        {match.building}
      </p>
      {(overflows || expanded) && (
        <button
          className="orbit-participant__toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls={descriptionId}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
      <dl className="orbit-participant__match-details">
        <div>
          <dt>Project similarity</dt>
          <dd className="orbit-participant__score">{Math.round(match.similarity * 100)}%</dd>
        </div>
        {match.contact?.trim() && (
          <div>
            <dt>Contact</dt>
            <dd>{match.contact}</dd>
          </div>
        )}
      </dl>
    </li>
  )
}

export function ParticipantPage({ supabase }: ParticipantPageProps) {
  const [name, setName] = useState('')
  const [building, setBuilding] = useState('')
  const [projectUrl, setProjectUrl] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [draftError, setDraftError] = useState('')
  const [draft, setDraft] = useState<(ProjectDraft & { needsReview: boolean }) | null>(null)
  const [contact, setContact] = useState('')
  const [shareContact, setShareContact] = useState(false)
  const [result, setResult] = useState<OrbitResponse | null>(null)
  const [editing, setEditing] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const buildingId = useId()
  const projectUrlId = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const confirmation = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (result && editing) nameInput.current?.focus()
    if (result && !editing) confirmation.current?.focus()
  }, [result, editing])

  async function draftFromLink() {
    const url = projectUrl.trim()
    if (drafting || submitting || !url) return

    setDraft(null)
    setDraftError('')
    setDrafting(true)

    try {
      const token = await getAccessToken(supabase)
      const { data, error: importError } = await supabase.functions.invoke<ProjectDraft>('orbit', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: { action: 'draft_from_link', url },
      })
      if (importError) throw importError
      if (!data?.description || !data.sourceUrl) throw new Error('Missing project draft')

      const needsReview = Boolean(building.trim())
      setDraft({ ...data, needsReview })
      if (!needsReview) setBuilding(data.description)
    } catch (failure) {
      const response = failure instanceof FunctionsHttpError
        ? await failure.context.json().catch(() => null) as { error?: unknown } | null
        : null
      setDraftError(typeof response?.error === 'string'
        ? response.error
        : 'We couldn’t draft from this link. You can try again or write your description.')
    } finally {
      setDrafting(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || drafting) return

    const trimmedName = name.trim()
    const trimmedBuilding = building.trim()
    if (!trimmedName || [...trimmedName].length > NAME_LIMIT) {
      setError('Enter a first name of up to 30 characters.')
      nameInput.current?.focus()
      return
    }
    if (!trimmedBuilding || [...trimmedBuilding].length > DESCRIPTION_LIMIT) {
      setError('Enter a project description of up to 500 characters.')
      return
    }

    setError('')
    setSubmitting(true)

    try {
      const token = await getAccessToken(supabase)
      const trimmedContact = contact.trim()
      const { data, error: orbitError } = await supabase.functions.invoke<OrbitResponse>('orbit', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: {
          name: trimmedName,
          building: trimmedBuilding,
          ...(trimmedContact ? { contact: trimmedContact } : {}),
          shareContact,
        },
      })

      if (orbitError || !data?.builderId || !Array.isArray(data.matches)) {
        throw orbitError ?? new Error('Invalid Orbit response')
      }

      setResult(data)
      setEditing(false)
    } catch (failure) {
      setError(failure instanceof FunctionsHttpError && failure.context.status === 410
        ? 'Your star has expired.'
        : 'We couldn’t save your project. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="orbit-participant">
      <div className="orbit-participant__content">
        <header className="orbit-participant__header">
          <p className="orbit-participant__brand">Orbit</p>
          <p>Supabase Builder Day Toronto</p>
        </header>

        {editing ? (
          <>
            <h1>{result ? 'Edit your project' : 'What are you building?'}</h1>
            <form className="orbit-participant__form" aria-busy={submitting} onSubmit={submit}>
              <fieldset disabled={submitting}>
                <label className="orbit-participant__field">
                  <span>First name</span>
                  <input
                    ref={nameInput}
                    name="name"
                    autoComplete="given-name"
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>

                <div className="orbit-participant__import" aria-busy={drafting}>
                  <label className="orbit-participant__field" htmlFor={projectUrlId}>
                    <span>GitHub or app link <small>(optional)</small></span>
                    <input
                      id={projectUrlId}
                      type="text"
                      inputMode="url"
                      autoComplete="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="https://github.com/you/project"
                      maxLength={2048}
                      value={projectUrl}
                      disabled={drafting}
                      onChange={(event) => {
                        setProjectUrl(event.target.value)
                        setDraftError('')
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault()
                          void draftFromLink()
                        }
                      }}
                    />
                  </label>
                  <button
                    className="orbit-participant__action orbit-participant__action--secondary"
                    type="button"
                    disabled={drafting || !projectUrl.trim()}
                    onClick={() => void draftFromLink()}
                  >
                    {drafting ? 'Reading project link…' : 'Draft with AI'}
                  </button>
                  {draftError && <p className="orbit-participant__error" role="alert">{draftError}</p>}
                  {draft && (
                    <div className="orbit-participant__draft">
                      {draft.needsReview && (
                        <>
                          <p>{draft.description}</p>
                          <button className="orbit-participant__toggle" type="button" onClick={() => {
                            setBuilding(draft.description)
                            setDraft({ ...draft, needsReview: false })
                          }}>
                            Use this draft
                          </button>
                        </>
                      )}
                      <p role="status">
                        {draft.needsReview ? 'Draft ready to review.' : 'Draft added. Review it before publishing.'}{' '}
                        <a href={draft.sourceUrl} target="_blank" rel="noreferrer">View source</a>
                      </p>
                    </div>
                  )}
                </div>

                <div className="orbit-participant__field">
                  <label htmlFor={buildingId}>Project description</label>
                  <textarea
                    id={buildingId}
                    name="building"
                    rows={5}
                    required
                    readOnly={drafting}
                    aria-describedby={`${buildingId}-visibility ${buildingId}-count`}
                    value={building}
                    onChange={(event) => setBuilding([...event.target.value].slice(0, DESCRIPTION_LIMIT).join(''))}
                  />
                  <span className="orbit-participant__field-note">
                    <span id={`${buildingId}-visibility`}>
                      Your description will appear on the event map.
                    </span>
                    <span id={`${buildingId}-count`}>
                      {[...building].length}/{DESCRIPTION_LIMIT}
                    </span>
                  </span>
                </div>

                <label className="orbit-participant__field">
                  <span>Contact <small>(optional)</small></span>
                  <input
                    name="contact"
                    placeholder="Email or social handle"
                    value={contact}
                    onChange={(event) => setContact(event.target.value)}
                  />
                </label>

                <label className="orbit-participant__consent">
                  <input
                    name="shareContact"
                    type="checkbox"
                    checked={shareContact}
                    onChange={(event) => setShareContact(event.target.checked)}
                  />
                  <span>Share my contact with my matches</span>
                </label>

                <button className="orbit-participant__action" type="submit" disabled={drafting}>
                  {result ? 'Save changes' : 'Join Orbit'}
                </button>
              </fieldset>
            </form>
            {submitting && <p role="status">Saving your project…</p>}
            {error && <p className="orbit-participant__error" role="alert">{error}</p>}
          </>
        ) : result && (
          <>
            <h1 ref={confirmation} tabIndex={-1}>You’re on the event map</h1>
            {result.matches.length === 0 ? (
              <p className="orbit-participant__muted">There are no matches yet.</p>
            ) : (
              <section className="orbit-participant__matches" aria-labelledby="orbit-matches">
                <h2 id="orbit-matches">Your project matches</h2>
                <ul>
                  {result.matches.map((match) => <MatchCard key={match.id} match={match} />)}
                </ul>
              </section>
            )}
            <div className="orbit-participant__actions">
              <Link
                className="orbit-participant__action"
                to={`/wall?focus=${encodeURIComponent(result.builderId)}`}
              >
                Find my star on the map
              </Link>
              <button
                className="orbit-participant__action orbit-participant__action--secondary"
                type="button"
                onClick={() => setEditing(true)}
              >
                Edit my project
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
