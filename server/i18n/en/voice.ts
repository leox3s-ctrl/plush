import type { Dict } from "../../../web/src/i18n/core.ts";

/** English for server/voice.ts. Keys = German text exactly as in the code. */
const en: Dict = {
  'Das Whisper-Modell fehlt ({model}).': 'The Whisper model is missing ({model}).',
  'Sprachnachrichten sind auf diesem Server noch nicht eingerichtet. {missing} Einrichten mit deploy/setup.sh.': 'Voice messages aren\'t set up on this server yet. {missing} Set them up with deploy/setup.sh.',
  'ffmpeg fehlt auf dem Server. Einrichten mit deploy/setup.sh.': 'ffmpeg is missing on the server. Set it up with deploy/setup.sh.',
  'Die Aufnahme ließ sich nicht lesen.': 'Couldn\'t read the recording.',
  'whisper.cpp fehlt auf dem Server. Einrichten mit deploy/setup.sh.': 'whisper.cpp is missing on the server. Set it up with deploy/setup.sh.',
  'Das Verschriften hat zu lange gedauert.': 'Transcribing took too long.',
  'Das Verschriften hat nicht geklappt.': 'Transcribing didn\'t work.',
  'In der Aufnahme war nichts zu verstehen.': 'Couldn\'t make out anything in the recording.',
  'Die Sprachnachricht konnte nicht gespeichert werden.': 'Couldn\'t save the voice message.',
  "Höchstens {n} Minuten pro Sprachnachricht.": "At most {n} minutes per voice message.",
};
export default en;
