import { GoogleSignin } from "@react-native-google-signin/google-signin";

export const configureGoogleSignin = () => GoogleSignin.configure({
  webClientId: '196911493674-ckh0hql1d8s8auii5bp3berm2lmej1k2.apps.googleusercontent.com',
  scopes: [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/drive.readonly',
  ],
});

let tokenPromise = null;

export const getGoogleAccessToken = async () => {
  if (tokenPromise) return tokenPromise;

  tokenPromise = (async () => {
    try {
      const { accessToken } = await GoogleSignin.getTokens();
      return accessToken;
    } finally {
      tokenPromise = null;
    }
  })();

  return tokenPromise;
};
