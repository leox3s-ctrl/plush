import { useEffect, type ReactNode } from 'react';
import { lang, locale } from './i18n';

/* Blog auf useplush.com: /blog (Liste) und /blog/<slug> (Artikel). Seit 29.11.
   Artikel stehen hier als Daten, Deutsch und Englisch nebeneinander. Neuen Artikel oben in POSTS eintragen.
   Body-Zeilen: "## " = Zwischenüberschrift, "- " = Listenpunkt, sonst Absatz. `Code` in Backticks.
   Ton: wie ein Mensch schreibt. Konkret, kurze und lange Sätze gemischt, ehrlich über Grenzen, keine Gedankenstriche,
   keine Floskeln wie „In der heutigen Zeit“, keine Dreier-Aufzählungen aus Gewohnheit, kein „Fazit“. */

type Text = { de: string; en: string };
type Scene = 'ask' | 'server' | 'voice';
type Post = { slug: string; date: string; color: string; scene: Scene; title: Text; teaser: Text; body: { de: string[]; en: string[] } };

export const POSTS: Post[] = [
  {
    slug: 'ask-first',
    date: '2026-11-29',
    color: 'teal',
    scene: 'ask',
    title: { de: 'Warum jeder Agent erst mal fragen muss', en: 'Why every agent has to ask first' },
    teaser: {
      de: 'Agenten, die einfach losschicken, sind beeindruckend, bis die erste falsche Mail raus ist. Deshalb fängt bei Plush jeder Agent mit Freigaben an.',
      en: 'Agents that just send things are impressive right up until the first wrong email goes out. That’s why every agent in Plush starts with approvals.',
    },
    body: {
      de: [
        'Es gibt diese Demos, in denen ein KI-Agent in zwei Minuten zwanzig Mails beantwortet. Sieht gut aus. Was man nicht sieht: wer hinterher alle zwanzig noch mal liest, weil man sich nicht sicher ist, was da eigentlich rausgegangen ist.',
        'Wir haben uns bei Plush für den langweiligeren Weg entschieden. Alles, was nach außen geht oder etwas verändert, legt dir ein neuer Agent erst mal vor. Eine Mail, eine Kündigung, ein Termin in einem fremden Kalender. Du liest kurz drüber und gibst frei, änderst etwas oder lehnst ab.',
        '## Klingt nach Mehrarbeit',
        'Am Anfang ist es das auch, ein bisschen. Aber einen Entwurf zu prüfen dauert ein paar Sekunden. Eine falsch verschickte Mail wieder einzufangen dauert deutlich länger, und manchmal geht es gar nicht.',
        'Dazu kommt: In den ersten Tagen merkst du ziemlich schnell, wo ein Agent gut ist und wo er danebenliegt. Das bekommst du nicht mit, wenn er alles still im Hintergrund erledigt.',
        '## Probezeit statt Schalter',
        'Freigaben sollen kein Dauerzustand sein. Neue Agenten starten deshalb in einer Probezeit. Plush merkt sich, was du freigibst, was du änderst und was du ablehnst. Läuft es eine Weile gut, schlägt Plush vor, dem Agenten bei bestimmten Aufgaben mehr Freiraum zu geben. Ob du das annimmst, entscheidest du.',
        'Macht der Agent einen Fehler, fällt er eine Stufe zurück. Bei einem neuen Kollegen würde man das ehrlich gesagt genauso machen.',
        '## Was trotzdem bleibt',
        'Jede Aktion steht im Protokoll, auch die, die ein Agent irgendwann ohne Rückfrage erledigen darf. Wenn du also in drei Wochen wissen willst, warum dein Fitnessstudio eine Kündigung bekommen hat, findest du es dort.',
        '[[log]]',
      ],
      en: [
        'You’ve probably seen the demos where an AI agent answers twenty emails in two minutes. Looks great. What you don’t see is the person who reads all twenty again afterwards, because they aren’t quite sure what actually went out.',
        'With Plush we picked the more boring route. Anything that leaves your account or changes something, a new agent shows you first. An email, a cancellation, an event in someone else’s calendar. You skim it and approve, edit, or reject.',
        '## Sounds like extra work',
        'At the start it is, a little. But checking a draft takes a few seconds. Getting a wrongly sent email back takes a lot longer, and sometimes you can’t.',
        'There’s another upside. In the first few days you find out pretty quickly where an agent is good and where it gets things wrong. You’d miss that if it did everything quietly in the background.',
        '## Probation, not an on/off switch',
        'Approvals aren’t meant to last forever. New agents start on probation. Plush keeps track of what you approve, what you change, and what you reject. Once things have gone well for a while, Plush suggests giving the agent more room for certain tasks. Whether you accept is up to you.',
        'If the agent makes a mistake, it drops back a level. Honestly, that’s how you’d treat a new colleague too.',
        '## What stays',
        'Every action is logged, including the ones an agent is eventually allowed to do without asking. So if you want to know in three weeks why your gym got a cancellation letter, that’s where you’ll find it.',
        '[[log]]',
      ],
    },
  },
  {
    slug: 'runs-on-your-server',
    date: '2026-11-27',
    color: 'sun',
    scene: 'server',
    title: { de: 'Plush läuft bei dir, nicht bei uns', en: 'Plush runs on your server, not ours' },
    teaser: {
      de: 'Wir hätten Plush als Abo auf unseren Servern anbieten können. Haben wir nicht. Hier steht, warum, und was das für dich heißt.',
      en: 'We could have sold Plush as a subscription running on our servers. We didn’t. Here’s why, and what it means for you.',
    },
    body: {
      de: [
        'Die naheliegende Art, so etwas zu verkaufen, ist ein Abo. Du meldest dich an, alles läuft bei uns, du zahlst jeden Monat. Für uns wäre das bequem gewesen. Für dich hätte es bedeutet, dass deine Mails, Verträge und Kalender auf einem Server liegen, den du nicht kennst.',
        'Plush installierst du deshalb selbst. Auf einem gemieteten Server, die gibt es ab etwa 5 € im Monat, oder auf einem Mac mit Docker. Im Kern ist die Anleitung ein Befehl, den du ins Terminal kopierst. Wer noch nie ein Terminal offen hatte, braucht etwas länger, aber die Anleitung geht jeden Schritt mit.',
        '## Was wir von deinen Daten sehen',
        'Nichts. Wir haben keinen Zugang zu deiner Installation. Nach außen gehen nur die Anfragen an Claude und an die Dienste, die du selbst verbindest.',
        '[[flow]]',
        '## Dein eigenes Claude',
        'Plush denkt mit Claude. Dafür nimmst du dein eigenes Claude-Abo oder einen API-Key von Anthropic und zahlst direkt dort. Wir verdienen an deiner Nutzung nichts mit und können sie dir auch nicht nachträglich teurer machen.',
        '## Kostenlos und offen',
        'Plush kostet nichts. Der Code liegt offen auf GitHub, unter der Lizenz AGPL-3.0. Du kannst also nachlesen, was Plush auf deinem Server macht, statt uns einfach glauben zu müssen. Updates sind ebenfalls kostenlos, ein Abo zum Kündigen gibt es nicht.',
        'Plush ist noch jung und manches ist nicht fertig. Das sagen wir lieber vorher als hinterher. Wenn dich etwas stört, kannst du es melden oder selbst ändern.',
        '## Der Haken',
        'Es gibt einen: Für deinen Server bist du selbst verantwortlich. Fällt er aus, läuft Plush nicht. Updates gehen per Klick oder mit `plush update`, anstoßen musst du sie aber selbst. Wer sich darum gar nicht kümmern will, ist mit einem fertigen Cloud-Dienst vermutlich besser bedient.',
      ],
      en: [
        'The obvious way to sell something like this is a subscription. You sign up, everything runs on our side, you pay every month. That would have been convenient for us. For you it would have meant your emails, contracts, and calendar sitting on a server you know nothing about.',
        'So you install Plush yourself. On a rented server, which you can get from about €5 a month, or on a Mac with Docker. At its core the guide is one command you paste into a terminal. If you’ve never opened a terminal, it takes a bit longer, but the guide walks you through every step.',
        '## What we see of your data',
        'Nothing. We have no access to your installation. The only things that leave it are requests to Claude and to the services you connect yourself.',
        '[[flow]]',
        '## Your own Claude',
        'Plush thinks with Claude. You use your own Claude subscription or an Anthropic API key and pay there directly. We don’t take a cut of your usage, and we can’t make it more expensive later.',
        '## Free and open',
        'Plush costs nothing. The code is public on GitHub under the AGPL-3.0 license. So you can read what Plush does on your server instead of just taking our word for it. Updates are free too, and there’s no subscription to cancel.',
        'Plush is still young and some things aren’t finished. We’d rather say that up front. If something bothers you, you can report it or change it yourself.',
        '## The catch',
        'There is one: your server is your responsibility. If it goes down, Plush doesn’t run. Updates are one click or `plush update`, but you have to start them. If you don’t want to deal with any of that, a hosted cloud service is probably the better fit.',
      ],
    },
  },
  {
    slug: 'voice-messages',
    date: '2026-11-25',
    color: 'rose',
    scene: 'voice',
    title: { de: 'Sprachnachrichten, die deinen Server nicht verlassen', en: 'Voice messages that never leave your server' },
    teaser: {
      de: 'Manchmal ist Tippen zu viel. Du kannst deinen Agenten deshalb Sprachnachrichten schicken. Umgewandelt werden sie auf deinem eigenen Server.',
      en: 'Sometimes typing is too much. So you can send your agents voice messages, and they get transcribed on your own server.',
    },
    body: {
      de: [
        'Die meisten Aufträge sind kurz. „Kündige mein Fitnessstudio zum nächstmöglichen Termin.“ „Such mir für Donnerstag einen Termin mit Jana.“ So was tippt man nicht gern auf dem Handy, schon gar nicht unterwegs.',
        'Im Chat und über Telegram kannst du deinen Agenten deshalb eine Sprachnachricht schicken. Plush macht daraus Text, und der Agent arbeitet damit wie mit jeder anderen Nachricht.',
        '## Wo die Aufnahme hingeht',
        'Für die Umwandlung gibt es zwei bequeme Wege: die Spracherkennung im Browser oder eine Schnittstelle wie die von OpenAI. Bei beiden landet deine Stimme bei einem fremden Anbieter.',
        'Plush nimmt stattdessen Whisper, ein offenes Spracherkennungsmodell, das direkt auf deinem Server läuft. Die Aufnahme verlässt ihn nicht, und pro Minute kostet es auch nichts extra.',
        '## Wie schnell ist das?',
        'Auf unserem Testserver braucht eine Nachricht von fünf Sekunden etwa zwei Sekunden, eine von zwanzig Sekunden rund fünf. Wir haben auch ein kleineres Modell ausprobiert. Das war dreimal so schnell, hat sich bei echten Stimmen aber zu oft verhört. Ein Auftrag mit dem falschen Namen ist schlimmer als drei Sekunden warten.',
        '[[speed]]',
        '## Lieber erst lesen?',
        'Wenn du sehen willst, was angekommen ist, bevor es losgeht, tippst du in der Aufnahmeleiste auf „Als Text“. Dann landet die Umschrift im Eingabefeld und du kannst noch etwas ändern.',
      ],
      en: [
        'Most tasks are short. “Cancel my gym membership at the earliest date.” “Find a slot with Jana on Thursday.” Not something you enjoy typing on your phone, least of all while you’re out.',
        'So in the chat and on Telegram you can send your agents a voice message. Plush turns it into text, and the agent handles it like any other message.',
        '## Where the recording goes',
        'There are two easy ways to transcribe audio: the browser’s built-in speech recognition, or an API like OpenAI’s. Either way, your voice ends up with a third party.',
        'Plush uses Whisper instead, an open speech recognition model that runs right on your server. The recording never leaves it, and there’s no per-minute fee.',
        '## How fast is it?',
        'On our test server a five-second message takes about two seconds, a twenty-second one around five. We also tried a smaller model. It was three times faster but misheard real voices too often. A task with the wrong name in it is worse than waiting three seconds.',
        '[[speed]]',
        '## Rather read it first?',
        'If you want to see what came through before anything happens, tap “As text” in the recording bar. The transcript lands in the input field and you can still edit it.',
      ],
    },
  },
];

const en = lang === 'en';
const pick = (x: Text) => (en ? x.en : x.de);
const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
/** `code` im Fließtext */
const inline = (s: string): ReactNode[] => s.split(/(`[^`]+`)/).map((p, i) => (p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p));

function Body({ lines }: { lines: string[] }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fig = l.match(/^\[\[(\w+)\]\]$/);
    if (fig) out.push(<Figure key={i} name={fig[1]} />);
    else if (l.startsWith('## ')) out.push(<h2 key={i}>{l.slice(3)}</h2>);
    else if (l.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2));
      i--;
      out.push(<ul key={i}>{items.map((it, k) => <li key={k}>{inline(it)}</li>)}</ul>);
    } else out.push(<p key={i}>{inline(l)}</p>);
  }
  return <>{out}</>;
}

/* ---------- Bilder ----------
   Keine Fotos, keine generierten Bilder: kleine Szenen aus HTML im Stil der Startseite (Haarlinien, Off-White, eine Farbe pro Artikel).
   Der Plüsch (Fell aus /fell + Augen wie auf der Startseite) nur im Titelbild des Artikels, nie in der Liste: höchstens einer pro Bildschirm. */

const EY = 22.5, EL = 15.4, ER = 24.6;
function Plushie({ color }: { color: string }) {
  return (
    <div className="bp-plush" aria-hidden="true">
      <img src={`/fell/${color}-fluffy.webp`} alt="" width={256} height={256} draggable={false} />
      <svg viewBox="0 0 40 40"><ellipse cx={EL} cy={EY} rx="2.5" ry="3.7" /><ellipse cx={ER} cy={EY} rx="2.5" ry="3.7" /></svg>
    </div>
  );
}

function SceneAsk() {
  return (
    <div className="bs-card bs-ask">
      <p className="bs-meta"><span className="bs-dot" />{en ? 'Approval needed' : 'Freigabe nötig'}</p>
      <p className="bs-title">{en ? 'Email to FitPoint gym' : 'Mail an FitPoint Studio'}</p>
      <p className="bs-line">{en ? 'I’m cancelling my membership at the earliest possible date …' : 'hiermit kündige ich meine Mitgliedschaft zum nächstmöglichen Termin …'}</p>
      <div className="bs-btns"><span className="bs-btn">{en ? 'Edit' : 'Ändern'}</span><span className="bs-btn dark">{en ? 'Approve' : 'Freigeben'}</span></div>
    </div>
  );
}
function SceneServer() {
  return (
    <div className="bs-server">
      <div className="bs-card bs-rack">
        <p className="bs-meta">{en ? 'your-server' : 'dein-server'}</p>
        {[0, 1, 2].map((i) => <div key={i} className="bs-slot"><span className="bs-led" /><span className="bs-bar" style={{ width: `${[62, 44, 54][i]}%` }} /></div>)}
      </div>
      <span className="bs-wire" />
      <span className="bs-chip">Claude</span>
    </div>
  );
}
function SceneVoice() {
  const bars = [6, 10, 16, 9, 20, 26, 14, 22, 30, 18, 12, 24, 16, 8, 14, 20, 11, 6];
  return (
    <div className="bs-voice">
      <div className="bs-bubble">
        <span className="bs-play" />
        <span className="bs-wave">{bars.map((h, i) => <i key={i} style={{ height: h }} />)}</span>
        <span className="bs-time">0:05</span>
      </div>
      <div className="bs-bubble bs-text">{en ? '“Cancel my gym membership at the earliest date.”' : '„Kündige mein Fitnessstudio zum nächstmöglichen Termin.“'}</div>
    </div>
  );
}
const SCENES = { ask: SceneAsk, server: SceneServer, voice: SceneVoice };

function Cover({ post, big }: { post: Post; big?: boolean }) {
  const S = SCENES[post.scene];
  return (
    <div className={`bp-cover tint-${post.color}${big ? ' big' : ''}`} role="img" aria-label={pick(post.title)}>
      <div className="bp-scene"><S /></div>
      {big && <Plushie color={post.color} />}
    </div>
  );
}

/** Grafiken im Text, je mit Bildunterschrift. Beispieldaten sind als solche markiert. */
function Figure({ name }: { name: string }) {
  if (name === 'log') {
    const rows = en
      ? [['Mon 09:12', 'Email to FitPoint gym', 'approved', 'ok'], ['Mon 11:40', 'Reply to Jana: Thursday 3 pm', 'edited', 'edit'], ['Tue 08:03', 'Order return label', 'rejected', 'no'], ['Tue 16:25', 'Add dentist to calendar', 'on its own', 'auto']]
      : [['Mo 09:12', 'Mail an FitPoint Studio', 'freigegeben', 'ok'], ['Mo 11:40', 'Antwort an Jana: Donnerstag 15 Uhr', 'geändert', 'edit'], ['Di 08:03', 'Rücksendeetikett bestellen', 'abgelehnt', 'no'], ['Di 16:25', 'Zahnarzt in den Kalender', 'selbstständig', 'auto']];
    return (
      <figure className="bf">
        <div className="bf-panel bf-log">
          {rows.map(([when, what, st, k]) => <div key={when} className="bf-row"><time>{when}</time><span>{what}</span><b className={`bf-st ${k}`}>{st}</b></div>)}
        </div>
        <figcaption>{en ? 'What the log looks like. Example with made-up entries.' : 'So sieht das Protokoll aus. Beispiel mit ausgedachten Einträgen.'}</figcaption>
      </figure>
    );
  }
  if (name === 'flow') {
    return (
      <figure className="bf">
        <div className="bf-panel bf-flow">
          <div className="bf-home">
            <p className="bf-label">{en ? 'Your server or Mac' : 'Dein Server oder Mac'}</p>
            <div className="bf-chips"><span>Plush</span><span>{en ? 'Your agents' : 'Deine Agenten'}</span><span>{en ? 'Your data' : 'Deine Daten'}</span></div>
          </div>
          <div className="bf-out">
            <p className="bf-to"><span className="bf-arrow" />Claude</p>
            <p className="bf-to"><span className="bf-arrow" />{en ? 'Services you connect' : 'Dienste, die du verbindest'}</p>
            <p className="bf-to off"><span className="bf-arrow" />{en ? 'Us: no access' : 'Wir: kein Zugang'}</p>
          </div>
        </div>
        <figcaption>{en ? 'Only two kinds of requests leave your installation.' : 'Aus deiner Installation gehen nur zwei Arten von Anfragen raus.'}</figcaption>
      </figure>
    );
  }
  if (name === 'speed') {
    const rows: [string, number, number, string][] = [[en ? '5-second message' : 'Nachricht, 5 s', 5, 2, en ? '≈ 2 s' : '≈ 2 s'], [en ? '20-second message' : 'Nachricht, 20 s', 20, 5, en ? '≈ 5 s' : '≈ 5 s']];
    return (
      <figure className="bf">
        <div className="bf-panel bf-speed">
          {rows.map(([label, len, took, txt]) => (
            <div key={label} className="bf-srow">
              <span className="bf-slabel">{label}</span>
              <span className="bf-track"><i className="bf-len" style={{ width: `${(len / 20) * 100}%` }} /><i className="bf-took" style={{ width: `${(took / 20) * 100}%` }} /></span>
              <span className="bf-sval">{txt}</span>
            </div>
          ))}
          <p className="bf-key"><i className="bf-len" />{en ? 'Recording' : 'Aufnahme'}<i className="bf-took" />{en ? 'Time to text' : 'Bis zum Text'}</p>
        </div>
        <figcaption>{en ? 'Measured on our test server with Whisper “small”.' : 'Gemessen auf unserem Testserver mit Whisper „small“.'}</figcaption>
      </figure>
    );
  }
  return null;
}

function useMeta(title: string, desc: string) {
  useEffect(() => {
    document.title = title;
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', desc);
  }, [title, desc]);
}

function Index() {
  useMeta(`Blog · Plush`, en ? 'Notes on building Plush: how the agents work, why they ask first, and what runs where.' : 'Notizen aus der Arbeit an Plush: wie die Agenten arbeiten, warum sie erst fragen und was wo läuft.');
  return (
    <section className="band doc"><div className="frame doc-in blog">
      <p className="kicker">Blog</p>
      <h1>{en ? 'Notes from the workshop' : 'Notizen aus der Werkstatt'}</h1>
      <p className="lede">{en ? 'How Plush works, why we built it the way we did, and where it still falls short.' : 'Wie Plush funktioniert, warum wir es so gebaut haben und wo es noch hakt.'}</p>
      <ol className="blog-list">
        {POSTS.map((p) => (
          <li key={p.slug}>
            <a href={`/blog/${p.slug}`}>
              <Cover post={p} />
              <div className="blog-li-text">
                <time dateTime={p.date}>{fmt(p.date)}</time>
                <h2>{pick(p.title)}</h2>
                <p>{pick(p.teaser)}</p>
                <span className="blog-more">{en ? 'Read' : 'Weiterlesen'}</span>
              </div>
            </a>
          </li>
        ))}
      </ol>
    </div></section>
  );
}

function Article({ post }: { post: Post }) {
  useMeta(`${pick(post.title)} · Plush`, pick(post.teaser));
  const i = POSTS.indexOf(post);
  const next = POSTS[i + 1] ?? POSTS[0];
  return (
    <article className="band doc"><div className="frame doc-in blog blog-post">
      <a className="blog-back" href="/blog">← {en ? 'All posts' : 'Alle Beiträge'}</a>
      <time dateTime={post.date}>{fmt(post.date)}</time>
      <h1>{pick(post.title)}</h1>
      <p className="lede">{pick(post.teaser)}</p>
      <Cover post={post} big />
      <div className="blog-body"><Body lines={en ? post.body.en : post.body.de} /></div>
      <aside className="blog-end">
        <p>{en ? 'Want to try it?' : 'Lust, es auszuprobieren?'}</p>
        <a className="btn dark" href="/install">{en ? 'Get started' : 'Loslegen'}</a>
      </aside>
      {next !== post && <p className="blog-next">{en ? 'Next' : 'Weiter'}: <a href={`/blog/${next.slug}`}>{pick(next.title)}</a></p>}
    </div></article>
  );
}

/** /blog oder /blog/<slug>; unbekannter Slug zeigt die Liste. */
export function BlogPage({ path }: { path: string }) {
  const slug = path.replace(/^\/blog\/?/, '');
  const post = POSTS.find((p) => p.slug === slug);
  return post ? <Article post={post} /> : <Index />;
}
