export const whatsAppPilotCapacity = 5;
export const whatsAppPilotMessagesPerDay = 10;

const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function whatsAppPilotDay(timestamp: number) {
  return calendar.format(timestamp);
}
