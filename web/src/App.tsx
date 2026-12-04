import { onAuthStateChanged, type User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import Dashboard from './Dashboard';
import { auth } from './firebase';
import Login from './Login';

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  if (user === undefined) return <div className="loading">読み込み中…</div>;
  return user ? <Dashboard key={user.uid} /> : <Login />;
}
