// Service settings. Edit this file once before publishing (the steps are in the setup guide inside docs/).

export const CONFIG = {
  // Copy these values from: Firebase Console > Project settings > Your apps > Web app > firebaseConfig.
  // (The apiKey is not a secret; the real protection is in firestore.rules.)
  firebase: {
    apiKey: 'PASTE_API_KEY_HERE',
    authDomain: 'PASTE_PROJECT_ID.firebaseapp.com',
    projectId: 'PASTE_PROJECT_ID',
    appId: 'PASTE_APP_ID',
  },

  // Service id inside the database: lowercase English letters, digits and dashes only. Do not change it after you start.
  serviceId: 'habib-girgis',

  // Name of the service of this installation: used until a service of its own is open, and by an old setup made before the platform
  // existed (the admins can change it later from the settings screen).
  serviceName: 'خدمة حبيب جرجس لحديثي التخرج',

  // Name shown where no single service is open: the sign-in screen, the choose-a-service screen and the owner's own pages.
  // Keep it equal to "name" in public/manifest.webmanifest (the name of the installed app).
  platformName: 'منصة الخدمات',

  // Prefix of the QR code value (2 to 4 English letters). It stops the QR code of another service from being accepted by mistake.
  qrPrefix: 'HG',

  // The two lines printed under the logo on every attendance card (the logo itself is public/icons/icon-512.png).
  card: { title: 'أسرة القديس حبيب جرجس', subtitle: 'لحديثي التخرج' },
};

export const isConfigured = () => !/^PASTE/i.test(String(CONFIG.firebase.apiKey || 'PASTE'));
