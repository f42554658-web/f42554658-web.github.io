import QRCode from "qrcode";
export const makeQR = (s: { id: string; name: string; stage?: string }) =>
  QRCode.toDataURL(JSON.stringify({ id: s.id, name: s.name, stage: s.stage ?? "خدمة شباب" }), { margin: 1, width: 240 });
