import { useEffect, useState } from 'react'
import BoreLogForm from './components/BoreLogForm'
import ImageUpload from './components/ImageUpload'
import QueueList from './components/QueueList'
import { startSyncEngine } from './lib/sync'
import './App.css'

type Tab = 'form' | 'photo' | 'queue' | 'map'

function useOnlineStatus() {
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  return online
}

function App() {
  const [tab, setTab] = useState<Tab>('form')
  const online = useOnlineStatus()

  // Start the sync engine once: syncs on load and on every reconnect
  useEffect(() => {
    startSyncEngine()
  }, [])

  return (
    <div className="app">
      <header className="app-header">
        <h1>Offline PoC</h1>
        <span className={online ? 'status status-online' : 'status status-offline'}>
          {online ? '● Online' : '● Offline'}
        </span>
      </header>

      <nav className="tabs">
        <button
          className={tab === 'form' ? 'tab active' : 'tab'}
          onClick={() => setTab('form')}
        >
          Bore Log Form
        </button>
        <button
          className={tab === 'photo' ? 'tab active' : 'tab'}
          onClick={() => setTab('photo')}
        >
          Photo
        </button>
        <button
          className={tab === 'queue' ? 'tab active' : 'tab'}
          onClick={() => setTab('queue')}
        >
          Sync Queue
        </button>
        <button
          className={tab === 'map' ? 'tab active' : 'tab'}
          onClick={() => setTab('map')}
        >
          Map
        </button>
      </nav>

      <main className="content">
        {tab === 'form' && <BoreLogForm />}
        {tab === 'photo' && <ImageUpload />}
        {tab === 'queue' && <QueueList />}
        {tab === 'map' && <p className="placeholder">Offline map — coming later</p>}
      </main>
    </div>
  )
}

export default App
