// App-level settings that are safe to be public. Fill these in as the accounts get created (see docs/native-setup.md).
export const appConfig = {
  appBuild: 1,                       // bump with every store release; config/app.minBuild in Firestore can force an update
  sentryLoaderKey: '',               // Sentry project loader key (errors without personal data); off while empty
  supportEmail: '',                  // shown in Settings > Help when set
  revenueCatKeys: { ios: '', android: '' }, // public SDK keys from RevenueCat; purchases stay off while empty
  useServerFunctions: false,         // true once the Cloud Functions in functions/ are deployed (server-side account deletion)
  storeLinks: {
    ios: 'https://apps.apple.com/account/subscriptions',
    android: 'https://play.google.com/store/account/subscriptions',
  },
};
