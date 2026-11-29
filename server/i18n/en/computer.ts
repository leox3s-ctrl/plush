import type { Dict } from "../../../web/src/i18n/core.ts";

/** Englisch für server/computer.ts. Schlüssel = deutscher Text genau wie im Code. */
const en: Dict = {
  'Docker ist auf diesem Rechner nicht installiert.': "Docker isn't installed on this machine.",
  'Docker läuft gerade nicht.': "Docker isn't running right now.",
  'Docker-Netz für die Agenten-Rechner ließ sich nicht anlegen: {err}': "Couldn't create the Docker network for the agent computers: {err}",
  'Der Rechner des Agenten ließ sich nicht starten: {err}': "Couldn't start the agent's computer: {err}",
  'Das Image „{image}“ fehlt. Bauen mit: docker build -t {image} computer/': 'The image "{image}" is missing. Build it with: docker build -t {image} computer/',
  'Der Rechner des Agenten ließ sich nicht anlegen: {err}': "Couldn't create the agent's computer: {err}",
  'Der Bildschirm des Rechners ist nicht hochgefahren.': "The computer's screen didn't come up.",
};
export default en;
