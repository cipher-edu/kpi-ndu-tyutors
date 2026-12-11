/** D-118: xarita nuqtasi va kalitsiz bepul Yandex xarita vidjeti URL'i (sof, server/klient/test uchun umumiy). */
export type MapPoint = { lat: number; lng: number; accuracyM?: number | null; label: string; tone: "visit" | "student" };

/** Kalitsiz bepul Yandex xarita vidjeti (iframe `map-widget/v1`): tashrif — qizil, talaba manzili — ko'k nuqta. Faqat ko'rsatish. */
export function widgetSrc(points: MapPoint[]): string {
  const f = (x: number) => x.toFixed(6);
  const pt = points.map((p) => `${f(p.lng)},${f(p.lat)},${p.tone === "visit" ? "pm2rdm" : "pm2blm"}`).join("~");
  const c = points[0];
  return `https://yandex.uz/map-widget/v1/?ll=${f(c.lng)},${f(c.lat)}&z=17&pt=${pt}`;
}

/** "Yandex Xaritada ochish" havolasi. */
export function openInYandexHref(p: { lat: number; lng: number }): string {
  return `https://yandex.uz/maps/?pt=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&z=17&l=map`;
}
