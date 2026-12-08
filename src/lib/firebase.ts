import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Configuración web de Firebase: es pública por diseño (va en el cliente). La seguridad
// la dan las reglas de Firestore y la restricción de la clave por dominio en Google Cloud.
const config = {
  apiKey: 'AIzaSyD_7EXiqKryoa8xuS_l--nNKJlka1u3nFw',
  authDomain: 'nataliegos.firebaseapp.com',
  projectId: 'nataliegos',
  appId: '1:679584785418:web:72d88f9e258d04700debf3',
};

const app = getApps()[0] ?? initializeApp(config);
export const auth = getAuth(app);
export const db = getFirestore(app);
