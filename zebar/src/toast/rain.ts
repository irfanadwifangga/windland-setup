/** A warning from BMKG for where you are (`windland rain now`, helper/src/rain.rs). Times in Unix ms. */
export interface Rain {
  id: string;
  /** In the language that was asked for: "Hujan Lebat disertai Petir". */
  event: string;
  from: number;
  until: number;
  /** A map of it. */
  url: string | null;
}

/** BMKG brings out the same rain again every so often: a few more minutes of it are no news. */
const LONGER_MS = 30 * 60 * 1000;

/** `said`: until when the last warning that you have seen was. */
export function isNews(rain: Rain, said: number, now: number) {
  return rain.until > now && rain.until >= said + LONGER_MS;
}
