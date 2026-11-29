interface CapacitorAndroidConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    androidScheme?: string;
    cleartext?: boolean;
  };
  android?: {
    buildOptions?: {
      keystorePath?: string;
      keystoreAlias?: string;
    };
  };
  plugins?: Record<string, Record<string, unknown>>;
}

const config: CapacitorAndroidConfig = {
  appId: 'com.playhive.arcade',
  appName: 'Play Hive',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    buildOptions: {
      keystorePath: 'android/keystore/playhive-release.keystore',
      keystoreAlias: 'playhive',
    },
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#071127',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#071127',
    },
  },
};

export default config;
