const gh = (r: string) => `https://github.com/Toom68/${r}`;

export interface ProjectData {
  id: string;
  obj: number;
  title: string;
  kicker: string;
  stack: string;
  objLabel: string;
  src: string;
  copy: string[];
  spec: { k: string; v: string }[];
  links: { href: string; label: string }[];
}

// `copy` paragraphs allow <strong> only. `obj` picks the object the renderer builds, and the band of source it is built from.
export const projects: ProjectData[] = [
  {
    id: 'council',
    src: 'multiagentcouncil-orca/src/engine.ts',
    obj: 1,
    title: 'Multiagent Council',
    kicker: 'Agents review a project on their own, then argue about what they found.',
    stack: 'TypeScript, Node 22',
    objLabel: 'Fifteen seats round a scribe, drawn with characters from the council engine’s TypeScript.',
    copy: [
      'One agent reviewing code misses things, and it rarely argues with itself. So the council splits a review into independent seats and makes them <strong>challenge each other</strong> before anything reaches me.',
      'The run is bounded on purpose, with limits on rounds, launches, concurrency and deadlines, and its state lives in a durable journal. A scribe writes up the result and keeps the disagreements in.',
    ],
    spec: [
      { k: 'Runtime deps', v: '0' },
      { k: 'Tests', v: '725 passing, CI on Node 22 and 24' },
      { k: 'Live run', v: '15 seats, full protocol' },
      { k: 'Agent lanes', v: 'devin, codex, claude' },
    ],
    links: [{ href: gh('multiagentcouncil-orca'), label: 'multiagentcouncil-orca on GitHub' }],
  },
  {
    id: 'skills',
    src: 'clean.mjs + borrow.mjs',
    obj: 2,
    title: 'Orca skills',
    kicker: 'Skills for running more agents than one PC can hold.',
    stack: 'JavaScript, Node 18',
    objLabel: 'Two RAM sticks for two PCs, drawn with characters from clean.mjs and borrow.mjs.',
    copy: [
      '<strong>clean</strong> lists every live agent session with its real memory use, warns the agent, gives it time to save, then closes it. Long chats get trimmed instead, after the transcript is saved to disk. It refuses to close itself.',
      '<strong>ram-borrower</strong> starts agents on the PC downstairs when this one is full. It screenshots that PC first to check nobody is using it, and pauses its agents if someone sits down.',
    ],
    spec: [
      { k: 'One devin session', v: 'about 2.8 GB, and it grows' },
      { k: 'clean verbs', v: 'list, peek, warn, close, trim' },
      { k: 'ram-borrower', v: 'two PCs on one LAN' },
      { k: 'Works from', v: 'Devin, Claude Code, Codex, Copilot' },
    ],
    links: [
      { href: gh('cleanskill'), label: 'clean' },
      { href: gh('ram-borrower'), label: 'ram-borrower' },
      { href: `${gh('multiagentcouncil-orca')}/tree/main/skills/council`, label: 'council skill' },
    ],
  },
  {
    id: 'jobhire',
    src: 'auto-job-hire-mcp/src/browser/guard.ts',
    obj: 3,
    title: 'auto-job-hire-mcp',
    kicker: "An MCP server that applies for jobs but can't press submit.",
    stack: 'TypeScript, MCP',
    objLabel: 'A padlock, drawn with characters from the network PII guard and the approval code.',
    copy: [
      "It finds entry-level jobs and fills in the forms, several at once. The AI decides what to write. It can't send anything: <strong>I approve each application</strong> on a page whose address the AI never sees.",
      'Until then a network guard aborts any request carrying my email, phone or surname, which also catches autosave and forms that post on Enter.',
    ],
    spec: [
      { k: 'Tools', v: '17, plus an apply_to_jobs prompt' },
      { k: 'Modes', v: 'sandbox, dry-run (default), live' },
      { k: 'Clients', v: 'Codex CLI, Devin CLI, Claude, Cursor' },
      { k: 'Tests', v: 'unit, browser and MCP end-to-end' },
    ],
    links: [{ href: gh('auto-job-hire-mcp'), label: 'auto-job-hire-mcp on GitHub' }],
  },
  {
    id: 'cadence',
    src: 'cadence/src/audio/voice.rs',
    obj: 4,
    title: 'Cadence',
    kicker: 'A music sequencer, written in Rust, that you can actually download.',
    stack: 'Rust, Windows and macOS',
    objLabel: 'A keyboard playing itself, drawn with characters from Cadence’s Rust voice code.',
    copy: [
      'Write drum patterns and melodies, arrange them into a song, mix, and export WAV, stems or MIDI. It runs offline with <strong>no account and no telemetry</strong>, and songs are plain JSON files.',
      'Native synthesis on a real-time audio engine. No Electron, no web runtime.',
    ],
    spec: [
      { k: 'Instruments', v: '203 built in, plus SoundFonts' },
      { k: 'Editors', v: 'step grid, piano roll, arranger, mixer' },
      { k: 'Input', v: 'any USB MIDI keyboard' },
      { k: 'Latest release', v: 'v1.4.0, self-updating' },
    ],
    links: [
      { href: `${gh('cadence')}/releases/latest`, label: 'Download Cadence' },
      { href: gh('cadence'), label: 'Source' },
    ],
  },
  {
    id: 'sentinel',
    src: 'Brisbane-Sentinel/web/src/map/transit.ts',
    obj: 5,
    title: 'Brisbane Sentinel',
    kicker: 'Every public dataset about Brisbane, on one live map.',
    stack: 'TypeScript, MapLibre, Tauri',
    objLabel: 'A tile of terrain with a river and towers, drawn with characters from the live transit layer.',
    copy: [
      'Council, state and federal open data, plus live buses, trains, ferries and trams, in one map-first console. Click anything and get a dossier with links to related things you can follow.',
      'Layers come live from the source APIs. The ones in use are cached locally and refreshed daily.',
    ],
    spec: [
      { k: 'Layers', v: '~8,000' },
      { k: 'Live vehicles', v: '~1,000 to 1,400 TransLink' },
      { k: 'Also live', v: 'traffic, aircraft, weather, hazards' },
      { k: 'Desktop app', v: 'macOS, Windows, Linux' },
    ],
    links: [
      { href: gh('Brisbane-Sentinel'), label: 'Brisbane-Sentinel on GitHub' },
      { href: `${gh('Brisbane-Sentinel')}/releases/latest`, label: 'Desktop app' },
    ],
  },
];

export const more = [
  { repo: 'Stanczyk-Sheets', name: 'Stanczyk Sheets', what: 'Ask SQL databases and Google Sheets questions in plain English. The model explores with tools until it can answer.', stack: 'Python' },
  { repo: 'Stanczyk', name: 'Orbit', what: 'A chat-driven planner for Google Calendar. It asks before it writes anything.', stack: 'Next.js' },
  { repo: 'translink-but-better', name: 'TransLink But Better', what: 'Brisbane transport PWA: saved stops, live arrivals, a live vehicle map.', stack: 'Next.js' },
  { repo: 'afterglow-ios', name: 'Afterglow', what: 'A native iPhone meditation app prototype.', stack: 'SwiftUI' },
  { repo: 'tempo-fitness', name: 'Tempo', what: 'A free workout tracker with live sessions and rest timers.', stack: 'Next.js' },
];
