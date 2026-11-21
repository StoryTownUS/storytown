/**
 * Loading jokes — film & writing insider humor.
 * Rotated during loading states when no explicit subMessage is provided.
 *
 * i18n: jokes are shipped per-locale as static arrays — no LLM translation
 * at runtime. Humor is adapted (not literal) so it lands naturally in each language.
 *
 * To add a new language:
 *   1. Add a joke array: const JOKES_XX: string[]
 *   2. Add a locale → array entry inside getLoadingJokes()
 */

// ─── English Jokes ───
const JOKES_EN: string[] = [
  // Film & writing insider jokes
  "A screenplay walked into a bar. FADE IN: confusion.",
  "First draft rule: if it's perfect, you didn't write it.",
  "My plot has more holes than Swiss cheese. The cheese had better structure.",
  "The director yelled 'Cut!' — the editor had already left.",
  "INT. LOADING SCREEN — NIGHT. Nothing happens. Beautifully.",
  "Every great film started as a terrible first draft. This is yours.",
  "Method actors stay in character. Our server stays in loading.",
  "The villain's motivation? Still buffering.",
  "Three-act structure: waiting, still waiting, done.",
  "Spielberg's first take was probably bad too.",

  // Knock-knock & dad jokes
  "Knock knock. Who's there? Scene. Scene who? Scene better days.",
  "Knock knock. Who's there? Draft. Draft who? Draft dodger — no one wants to read the first one.",
  "Why did the screenwriter cross the road? To get to the second act.",
  "What's a director's favorite snack? Cut-cumber sandwiches.",
  "Why do editors make great friends? They always cut out the boring parts.",
  "What did Act 1 say to Act 3? You always get the best ending.",
  "Knock knock. Who's there? Plot. Plot who? Plot twist — I'm the antagonist.",

  // Tiny absurd micro-stories
  "A cloud auditioned for a sad scene. It rained for three days. Won an Oscar.",
  "Once, a comma saved a life. 'Let's eat, Grandma.' The screenplay was greenlit.",
  "A stunt double refused to jump. The chair did it instead. Standing ovation.",
  "The boom mic fell in love with the lead actress. It was always hanging around.",
  "A montage walked into a room. Five minutes later it had a career, a dog, and abs.",
  "The extra had one line. He rehearsed it 400 times. They cut the scene.",
  "Two subplots met at a party. They had nothing in common. Perfect chemistry.",
  "A flashback and a flash-forward walked into each other. Timelines were never the same.",
  "The credits rolled. Nobody moved. They were all still loading.",
];

// ─── Spanish Jokes — adapted humor, NOT literal translations ───
const JOKES_ES: string[] = [
  // Chistes de cine y escritura
  "Un guion entró a un bar. FADE IN: confusión.",
  "Regla del primer borrador: si es perfecto, no lo escribiste tú.",
  "Mi trama tiene más agujeros que un queso suizo. El queso tenía mejor estructura.",
  "El director gritó '¡Corten!' — el editor ya se había ido.",
  "INT. PANTALLA DE CARGA — NOCHE. No pasa nada. Hermosamente.",
  "Toda gran película empezó como un primer borrador terrible. Este es el tuyo.",
  "Los actores de método no salen del personaje. Nuestro servidor no sale de cargar.",
  "¿La motivación del villano? Aún cargando.",
  "Estructura de tres actos: esperar, seguir esperando, listo.",
  "La primera toma de Spielberg probablemente también fue mala.",

  // Toc toc y chistes malos
  "Toc toc. ¿Quién es? Escena. ¿Escena qué? Escena visto mejores días.",
  "Toc toc. ¿Quién es? Borrador. ¿Borrador qué? Borrador de la memoria — nadie quiere leer el primero.",
  "¿Por qué el guionista cruzó la calle? Para llegar al segundo acto.",
  "¿Cuál es el snack favorito del director? Pepinos en corte.",
  "¿Por qué los editores son buenos amigos? Siempre cortan las partes aburridas.",
  "¿Qué le dijo el Acto 1 al Acto 3? Tú siempre te llevas el mejor final.",
  "Toc toc. ¿Quién es? Trama. ¿Trama qué? Trama inesperada — soy el antagonista.",

  // Micro-historias absurdas
  "Una nube audicionó para una escena triste. Llovió tres días. Ganó un Oscar.",
  "Una vez, una coma salvó una vida. 'Vamos a comer, abuela.' El guion fue aprobado.",
  "El doble de riesgo se negó a saltar. La silla lo hizo. Ovación de pie.",
  "El micrófono boom se enamoró de la actriz. Siempre andaba cerca.",
  "Un montaje entró a una sala. Cinco minutos después tenía carrera, perro y abdominales.",
  "El extra tenía una línea. La ensayó 400 veces. Cortaron la escena.",
  "Dos subtramas se encontraron en una fiesta. No tenían nada en común. Química perfecta.",
  "Un flashback y un flash-forward chocaron. Las líneas temporales nunca fueron las mismas.",
  "Rodaron los créditos. Nadie se movió. Todos seguían cargando.",
];

// ─── Backwards-compatible export: English jokes as default ───
export const LOADING_JOKES = JOKES_EN;

/**
 * Returns the joke array for the given locale.
 * Falls back to English if the locale isn't supported.
 */
export function getLoadingJokes(locale: string): string[] {
  const map: Record<string, string[]> = {
    en: JOKES_EN,
    es: JOKES_ES,
  };
  return map[locale] ?? JOKES_EN;
}

// ─── Sign-off jokes — the last thing a person sees when signing out (owner 2026-11-03) ───
// Film-set humour about wrapping up. Keep them short (one line) and kind.
const SIGNOFF_EN: string[] = [
  "That's a wrap. Craft services is closing too.",
  "Martini shot called. See you on the next setup.",
  "The script supervisor noted where you left off. Continuity is safe.",
  "Go home. The dailies will still be there tomorrow.",
  "The gaffer turned off the lights. Your story stays on.",
  "Every editor's favourite words: picture lock. Ours: see you soon.",
  "Cut! Print it. Back to one tomorrow.",
  "The boom op finally gets to lower his arms.",
  "Somewhere, a PA is still looking for the director. It's not you anymore.",
  "Your characters promise not to change while you're gone. No promises about the villain.",
  "Wrap party's at your place. Bring snacks, not notes.",
  "Fade out. Roll credits. Your name's in them.",
  "Even Kubrick went home eventually. Probably.",
  "The extras have been released. You can go too.",
  "Second act problems? Sleep on it. Third acts happen in the shower.",
  "The clapper is down. The story is saved. Go live a little, you'll need material.",
];
const SIGNOFF_ES: string[] = [
  "Se acabó el rodaje. El catering también cerró.",
  "Último plano del día. Nos vemos en la próxima toma.",
  "La script anotó dónde lo dejaste. La continuidad está a salvo.",
  "Vete a casa. El material seguirá ahí mañana.",
  "El eléctrico apagó las luces. Tu historia sigue encendida.",
  "¡Corten! Se imprime. Mañana, a primera posición.",
  "El microfonista por fin puede bajar los brazos.",
  "Tus personajes prometen no cambiar mientras no estás. Del villano no respondemos.",
  "Fundido a negro. Créditos. Tu nombre está ahí.",
  "Hasta Kubrick se iba a casa alguna vez. Probablemente.",
  "Los extras ya se fueron. Tú también puedes.",
  "¿Problemas en el segundo acto? Duerme. Los terceros actos llegan en la ducha.",
];

/** One random sign-off joke for the locale (English fallback). */
export function pickSignOffJoke(locale: string, rand: () => number = Math.random): string {
  const list = ({ en: SIGNOFF_EN, es: SIGNOFF_ES } as Record<string, string[]>)[locale] ?? SIGNOFF_EN;
  return list[Math.floor(rand() * list.length) % list.length];
}
