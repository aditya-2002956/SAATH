export const mapsLink = (p) =>
  `https://maps.google.com/?q=${p.latitude.toFixed(6)},${p.longitude.toFixed(6)}`;

export function sosMessage(point) {
  const where = point
    ? `${point.isLastKnown ? 'My last known location' : 'My location'}: ${mapsLink(point)}`
    : 'My location is not available. Please call me.';
  return `SOS! I need help. ${where} (sent via SAATH)`;
}

export const safeMessage = () => 'I am safe now. Please ignore my earlier SOS. (sent via SAATH)';
