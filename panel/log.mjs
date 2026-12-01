// One JSON line per event: grep-able locally, shippable as-is. Never log payloads or secrets.
export const log = (level, event, fields = {}) => {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields });
  if (level === 'error') console.error(line);
  else console.log(line);
};
