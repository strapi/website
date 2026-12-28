export default ({ env }) => ({
  // The new Media Library is the default since Strapi 5.54. Set to true and
  // restart to return to the legacy UI — no assets, folders or settings are lost.
  useLegacyMediaLibrary: env.bool("STRAPI_USE_LEGACY_MEDIA_LIBRARY", false),
})
