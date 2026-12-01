// Pure helpers of the AI opponent: what is asked, and how the model's reply becomes an answer.
// No DOM here, so the server's test runner checks them directly.
import type { CountryCode } from '../../shared/protocol.ts';

// The prompts ask for the bare answer: the server grades it like a person's, typos included.
export const flagPrompt = (language: string): string =>
  `This is a national flag. Which country does it belong to? Answer with the country's name in ${language}, and nothing else.`;

export const mapPrompt = (country: string): string =>
  `Where is ${country}? Reply with only the latitude and longitude of its centre, as two decimal numbers separated by a comma.`;

// "  **Romania.**\n" -> "Romania"
export function cleanAnswer(text: string): string {
  const line = text.split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  return line.replace(/^[\s"'*`_]+|[\s"'*`_.!]+$/g, '').slice(0, 60);
}

// The first two numbers of the reply, signed by a hemisphere letter if any ("46.8°N, 8.2°E").
export function parseLatLon(text: string): { lat: number; lon: number } | null {
  const found = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*°?\s*([NSEWnsew])?\b/g)].slice(0, 2);
  if (found.length < 2) return null;
  const [lat, lon] = found.map(([, value, side]) => (side && /[SWsw]/.test(side) ? -Math.abs(Number(value)) : Number(value)));
  if (lat === undefined || lon === undefined) return null;
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

// The country whose label point is closest (great circle) to what the model answered.
export function nearest(points: { code: CountryCode; lat: number; lon: number }[], lat: number, lon: number): CountryCode | null {
  const rad = Math.PI / 180;
  let best: CountryCode | null = null;
  let bestDistance = Infinity;
  for (const p of points) {
    const h = Math.sin(((p.lat - lat) * rad) / 2) ** 2
      + Math.cos(lat * rad) * Math.cos(p.lat * rad) * Math.sin(((p.lon - lon) * rad) / 2) ** 2;
    if (h < bestDistance) {
      bestDistance = h;
      best = p.code;
    }
  }
  return best;
}

