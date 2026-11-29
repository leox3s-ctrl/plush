import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/mcp.ts. Schlüssel = deutscher Text genau wie im Code. Werkzeugbeschreibungen bleiben deutsch. */
const en: Dict = {
  'Programm auf deinem Rechner': 'Program on your computer',
  'Unbekannt': 'Unknown',
  'Da ist in Teamwerk etwas schiefgelaufen.': 'Something went wrong in Plush.',
  'Dieser Zugriff kommt nicht von Claude. Teamwerk verbindet sich nur mit Claude und Programmen auf deinem eigenen Rechner.': "This request doesn't come from Claude. Plush only connects to Claude and programs on your own computer.",
  'Nicht unterstützt (response_type).': 'Not supported (response_type).',
  'Die Anfrage von Claude ist unvollständig (PKCE fehlt). Versuch es dort noch einmal.': "Claude's request is incomplete (PKCE missing). Try again there.",
  'Diese Verbindung gibt es nicht mehr.': 'This connection no longer exists.',
};
export default en;
