/* Firebase 웹 앱 연결 */
window.KKFirebase = (async () => {
  const base = 'https://www.gstatic.com/firebasejs/12.6.0/';
  const { initializeApp } = await import(base + 'firebase-app.js');
  const sdk = await import(base + 'firebase-auth.js');
  const app = initializeApp({
    apiKey: 'AIzaSyBCNh0Wt-HLvM_uO3u9b4ibalPa6Dz9rHg',
    authDomain: 'student-class-notes.firebaseapp.com',
    projectId: 'student-class-notes',
    storageBucket: 'student-class-notes.firebasestorage.app',
    messagingSenderId: '629088272521',
    appId: '1:629088272521:web:1756e512595b02ff368658'
  });
  const auth = sdk.getAuth(app);
  await sdk.setPersistence(auth, sdk.browserSessionPersistence);
  await auth.authStateReady();
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return { auth, sdk, provider };
})();
