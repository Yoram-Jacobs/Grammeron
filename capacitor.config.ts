import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.grammeron.mobile',
  appName: 'Grammeron',
  webDir: 'dist',
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'never',
    scrollEnabled: true,
  },
};

export default config;
