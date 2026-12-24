import { config } from "../config.js";

export interface Point {
  lat: number;
  lng: number;
}

interface City {
  center: Point;
  areas: Record<string, Point>;
}

/** We have no geocoder, so addresses use a known area of the city for their coordinates. */
export const CITIES: Record<string, City> = {
  Bengaluru: {
    center: { lat: 12.9716, lng: 77.5946 },
    areas: {
      Indiranagar: { lat: 12.9784, lng: 77.6408 },
      Koramangala: { lat: 12.9352, lng: 77.6245 },
      Jayanagar: { lat: 12.925, lng: 77.5938 },
      Malleshwaram: { lat: 13.0031, lng: 77.5643 },
      Hebbal: { lat: 13.0358, lng: 77.597 },
    },
  },
  Mumbai: {
    center: { lat: 19.076, lng: 72.8777 },
    areas: {
      Bandra: { lat: 19.0596, lng: 72.8295 },
      Dadar: { lat: 19.0178, lng: 72.8478 },
      Andheri: { lat: 19.1136, lng: 72.8697 },
      Chembur: { lat: 19.0522, lng: 72.9005 },
      Powai: { lat: 19.1176, lng: 72.906 },
    },
  },
  Delhi: {
    center: { lat: 28.6139, lng: 77.209 },
    areas: {
      "Connaught Place": { lat: 28.6315, lng: 77.2167 },
      "Karol Bagh": { lat: 28.6519, lng: 77.1909 },
      "Hauz Khas": { lat: 28.5494, lng: 77.2001 },
      "Lajpat Nagar": { lat: 28.5677, lng: 77.2433 },
      "Civil Lines": { lat: 28.6814, lng: 77.2226 },
    },
  },
  Hyderabad: {
    center: { lat: 17.385, lng: 78.4867 },
    areas: {
      "Banjara Hills": { lat: 17.4156, lng: 78.4347 },
      Begumpet: { lat: 17.4447, lng: 78.4664 },
      Charminar: { lat: 17.3616, lng: 78.4747 },
      Secunderabad: { lat: 17.4399, lng: 78.4983 },
      Mehdipatnam: { lat: 17.3959, lng: 78.4312 },
    },
  },
  Chennai: {
    center: { lat: 13.0827, lng: 80.2707 },
    areas: {
      "T. Nagar": { lat: 13.0418, lng: 80.2341 },
      Mylapore: { lat: 13.0368, lng: 80.2676 },
      "Anna Nagar": { lat: 13.085, lng: 80.2101 },
      Adyar: { lat: 13.0012, lng: 80.2565 },
      Egmore: { lat: 13.0732, lng: 80.2609 },
    },
  },
  Pune: {
    center: { lat: 18.5204, lng: 73.8567 },
    areas: {
      Shivajinagar: { lat: 18.5308, lng: 73.8475 },
      "Koregaon Park": { lat: 18.5362, lng: 73.8939 },
      Kothrud: { lat: 18.5074, lng: 73.8077 },
      Hadapsar: { lat: 18.5089, lng: 73.926 },
      "Viman Nagar": { lat: 18.5679, lng: 73.9143 },
    },
  },
};

const OLD_NAMES: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", newdelhi: "Delhi", madras: "Chennai", poona: "Pune" };

export function parseCity(value: string): string | null {
  const key = value.toLowerCase().replace(/[^a-z]/g, "");
  return Object.keys(CITIES).find((city) => city.toLowerCase() === key) ?? OLD_NAMES[key] ?? null;
}

/** Coordinates for an area, or the city centre when the area is unknown. */
export function locate(city: string, area?: string): Point & { area: string } {
  const place = CITIES[city]!;
  const known = area ? place.areas[area] : undefined;
  return known ? { ...known, area: area! } : { ...place.center, area: "City centre" };
}

/** Straight-line (haversine) distance in kilometres. */
export function distanceKm(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const travelMinutes = (km: number) => Math.ceil(km * config.minutesPerKm);

/** Delivery ETA = prep time + travel. Dishes cook side by side, so the slowest one counts. */
export const etaMinutes = (prepMinutes: number[], km: number) => Math.max(0, ...prepMinutes) + travelMinutes(km);
