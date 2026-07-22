import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.mobileide',
  appName: 'Pokedev',
  webDir: 'dist',
  server: {
    cleartext: true
  }
};

export default config;