// Shared Firebase setup. Both apps await `session` for the signed-in user and Firestore.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import * as F from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyCqaCOJJkTeTltpvi18yoOjjxwcEBo-nXk',
  authDomain: 'workout-tracker-dfd01.firebaseapp.com',
  projectId: 'workout-tracker-dfd01',
  appId: '1:712284502486:web:50e3932ba3b38ba8124c77'
});
const auth = A.getAuth(app);
export const fs = F.getFirestore(app);
export { F };

function currentUser() {
  return new Promise(res => { const off = A.onAuthStateChanged(auth, u => { off(); res(u); }); });
}

function signInScreen() {
  const gate = document.getElementById('signin');
  gate.hidden = false;
  return new Promise(res => {
    document.getElementById('signinBtn').onclick = async () => {
      try { res((await A.signInWithPopup(auth, new A.GoogleAuthProvider())).user); }
      catch (e) { const el = document.getElementById('signinErr'); el.hidden = false; el.textContent = e.message; }
    };
  }).then(u => { gate.hidden = true; return u; });
}

export const session = (async () => {
  await A.setPersistence(auth, A.browserLocalPersistence);
  const user = (await currentUser()) || (await signInScreen());
  document.getElementById('account').textContent = user.email;
  document.getElementById('signout').hidden = false;
  document.getElementById('signout').onclick = () => A.signOut(auth).then(() => location.reload());
  return { uid: user.uid, email: user.email };
})();

// Firestore layout: users/{uid}/docs holds lift log data, users/{uid}/cal holds calorie data.
export async function userCol(name) {
  const { uid } = await session;
  return F.collection(fs, 'users', uid, name);
}
