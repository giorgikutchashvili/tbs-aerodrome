import { initializeApp } from 'firebase/app'
import { getFirestore } from 'firebase/firestore'
import { getAuth } from 'firebase/auth'

const firebaseConfig = {
  apiKey: "AIzaSyAScaWzD9V3Z1Yc4HeZeNJoezdmzie4rUo",
  authDomain: "tbs-aerodrome.firebaseapp.com",
  projectId: "tbs-aerodrome",
  storageBucket: "tbs-aerodrome.firebasestorage.app",
  messagingSenderId: "581182733198",
  appId: "1:581182733198:web:a1f739cfcdaae01828c2df",
}

const app = initializeApp(firebaseConfig)
export const db = getFirestore(app)
export const auth = getAuth(app)
