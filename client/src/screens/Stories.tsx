import { useEffect, useState, type FormEvent } from 'react';
import { api, type Person, type Story } from '../api.ts';
import { useVoiceNote } from '../use-voice-note.ts';
import { Masthead } from '../ui.tsx';
import { ERA_CHIPS } from '../../../shared/era.ts';
import './stories.css';

/**
 * STORIES — the shelf, and the three questions.
 *
 * Keepsake's idea in Burrow idioms (`docs/keepsake/MERGE-PLAN.md`): a photograph
 * rarely has a date and a family will not invent one, so a story asks who told
 * it, about when, and what they remember. Everything here is a token-driven
 * card; the wall's own surfaces arrive in a later phase.
 *
 * An era is offered as a chip, never typed into a date field — a label and a
 * sortable anchor year, kept apart, so `1950s` never resurfaces as "N years ago
 * today" on the first of January. The chips are the shared list
 * (`shared/era.ts`), not a second copy: every one of them is proven to parse
 * back to itself, and the composer can only offer what the parser accepts (a
 * phase 1-4 audit found the two lists had already drifted).
 */

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The shelf did not answer.';
}

/** 161 → "2:41". A shelf reads lengths, not floats. */
function clock(total: number): string {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function Stories({ me }: { me: Person }) {
  const [stories, setStories] = useState<Story[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [era, setEra] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Stories whose 'heard' or 'erase' is in flight: a second tap is refused. */
  const [pending, setPending] = useState<readonly string[]>([]);
  const voice = useVoiceNote();
  // The composer's ceiling, named once: the copy under the countdown and the
  // ten-second warning both read it.
  const MAX_SECONDS = 300;
  // A take that is being fetched, recorded or uploaded is not a take yet: filing
  // the story now would keep the words and throw the voice away.
  const takeInFlight =
    voice.state === 'recording' ||
    voice.state === 'saving' ||
    voice.requesting ||
    voice.uploading;

  const load = () =>
    api.storiesShelf()
      .then((shelf) => setStories(shelf.stories))
      .catch((error: unknown) => setNotice(message(error)));

  useEffect(() => {
    void load();
  }, []);

  async function keep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!title.trim() || !body.trim()) {
      setNotice('A story needs a title and something remembered.');
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await api.addStory({
        title: title.trim(),
        body_text: body.trim(),
        ...(era ? { era } : {}),
        ...(voice.media && voice.duration
          ? { voice_media_id: voice.media.id, seconds: voice.duration }
          : {}),
      });
      setTitle('');
      setBody('');
      setEra(null);
      void voice.discard();
      await load();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function heard(story: Story) {
    if (pending.includes(story.id)) return;
    setPending((now) => [...now, story.id]);
    try {
      await api.listenToStory(story.id);
      await load();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setPending((now) => now.filter((id) => id !== story.id));
    }
  }

  async function erase(story: Story) {
    if (pending.includes(story.id)) return;
    setPending((now) => [...now, story.id]);
    try {
      await api.eraseStory(story.id);
      await load();
      setNotice('That one is erased. The house keeps it in the archive.');
    } catch (error) {
      setNotice(message(error));
    } finally {
      setPending((now) => now.filter((id) => id !== story.id));
    }
  }

  return (
    <div className="stories-page">
      <Masthead sub="the family's own words about the photographs" />

      <form className="stories-compose" onSubmit={keep}>
        <h2 className="stories-heading">Tell the story</h2>
        <label className="stories-field">
          <span>What is it about</span>
          <input
            value={title}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="The farmhouse on the hill"
          />
        </label>
        <div className="stories-field">
          <span>About when</span>
          <div className="era-chips">
            {ERA_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className={era === chip ? 'era on' : 'era'}
                aria-pressed={era === chip}
                onClick={() => setEra(era === chip ? null : chip)}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
        <label className="stories-field">
          <span>What do you remember</span>
          <textarea
            value={body}
            maxLength={4000}
            rows={5}
            onChange={(event) => setBody(event.target.value)}
            placeholder="The farmhouse had no indoor plumbing until I was nine…"
          />
        </label>
        <div className="stories-voice">
          {!voice.supported ? (
            <span className="stories-recording">
              This browser cannot record a voice note — a phone or a tablet can.
            </span>
          ) : voice.state === 'idle' ? (
            <>
              <button type="button" className="stories-record" onClick={() => void voice.start()}>
                <span className="stories-record-dot" aria-hidden="true" /> Record a voice note
              </button>
              {voice.requesting ? (
                <span className="stories-recording" role="status">Asking for the microphone…</span>
              ) : null}
            </>
          ) : voice.state === 'recording' ? (
            <>
              {/* One announcement at the start, not one a second: the countdown is
                  drawn, and a live region that ticks 300 times drowns everything else
                  (the Owlery announces only its last ten seconds, and so does this). */}
              <span className="stories-recording">
                <span className="stories-record-dot live" aria-hidden="true" />
                Recording {clock(voice.seconds)} · up to 5:00
              </span>
              {/* A second live region that speaks once, not once a second. */}
              <span role="status">
                {voice.seconds >= MAX_SECONDS - 10 ? 'Ten seconds left' : ''}
              </span>
              <button type="button" className="stories-keep" onClick={() => void voice.stop()}>
                Stop
              </button>
            </>
          ) : voice.state === 'saving' ? (
            <span className="stories-recording" role="status">Saving the recording…</span>
          ) : (
            <>
              <span className="stories-recording">Voice note kept · {voice.duration === null ? '' : clock(voice.duration)}</span>
              <button type="button" className="stories-heard-btn" onClick={() => void voice.discard()}>
                Record again
              </button>
            </>
          )}
          {voice.error ? <span className="stories-voice-error" role="alert">{voice.error}</span> : null}
        </div>
        <div className="stories-actions">
          <p className="stories-note">Nothing leaves this house.</p>
          {/* A take in flight is not submittable: saving now would file the story
              without its voice and then discard the recording (a phase 1-4 audit
              finding, reproduced by tapping Stop then Keep). */}
          <button className="stories-keep" type="submit" disabled={saving || takeInFlight}>
            {saving ? 'Keeping…' : voice.state === 'recording' || takeInFlight ? 'Wait for the recording…' : 'Keep it'}
          </button>
        </div>
      </form>

      {notice ? <p className="stories-notice" role="status">{notice}</p> : null}

      <div className="stories-shelf">
        <h2 className="stories-heading">The shelf</h2>
        {stories === null ? (
          <p className="stories-empty">Reading the shelf…</p>
        ) : stories.length === 0 ? (
          <p className="stories-empty">No stories yet. Ask someone what they remember.</p>
        ) : (
          <ul className="stories-list">
            {stories.map((story) => (
              <li key={story.id} className="stories-card">
                <div className="stories-meta">
                  <span className="stories-teller">{story.teller_name}</span>
                  <span className="stories-era">{story.era_label ?? 'no date written down'}</span>
                </div>
                <h3>{story.title}</h3>
                <p className="stories-body">{story.body_text}</p>
                {story.voice_media_id && story.seconds ? (
                  <div className="stories-play">
                    {/* The recording is a media row: one URL, no second store. */}
                    <audio
                      controls
                      preload="none"
                      src={`/api/media/${encodeURIComponent(story.voice_media_id)}`}
                      aria-label={`Play ${story.teller_name}'s voice note, ${clock(story.seconds)}`}
                    />
                    <span className="stories-play-length">{clock(story.seconds)}</span>
                  </div>
                ) : null}
                <div className="stories-card-actions">
                  {story.listened ? (
                    <span className="stories-heard">Heard</span>
                  ) : (
                    <button
                      type="button"
                      className="stories-heard-btn"
                      disabled={pending.includes(story.id)}
                      onClick={(event) => {
                        // The control survives its own success, so focus is not
                        // dropped to <body> under a list that re-renders.
                        event.currentTarget.focus();
                        void heard(story);
                      }}
                    >
                      I have heard it
                    </button>
                  )}
                  {me.role === 'admin' || story.teller === me.id ? (
                    <button
                      type="button"
                      className="stories-erase"
                      disabled={pending.includes(story.id)}
                      onClick={() => void erase(story)}
                    >
                      Erase
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}