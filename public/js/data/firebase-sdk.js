// Firebase JS SDK is loaded from Google's CDN as ES modules (no build step). The first version that
// loads wins; the others are fallbacks in case a version is ever withdrawn. To move to a newer
// release, put its number first (see https://firebase.google.com/docs/web/alt-setup).
export const SDK_VERSIONS = ['12.17.1', '13.1.0', '12.12.0'];
export const sdkBase = (version) => `https://www.gstatic.com/firebasejs/${version}`;
