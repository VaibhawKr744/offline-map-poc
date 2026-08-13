import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet-draw'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw/dist/leaflet.draw.css'
import { enqueue } from '../lib/queue'
import { QUEUE_CHANGED } from '../lib/sync'

export default function MapView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current).setView([28.6139, 77.209], 13) // New Delhi
    mapRef.current = map

    // OSM tiles — these requests are what the service worker's CacheFirst
    // rule intercepts. Every tile viewed online becomes available offline.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    }).addTo(map)

    // Layer that holds the user's drawings + the draw toolbar
    const drawnItems = new L.FeatureGroup()
    map.addLayer(drawnItems)

    const drawControl = new L.Control.Draw({
      draw: {
        polyline: { shapeOptions: { color: '#aa3bff', weight: 4 } },
        polygon: { shapeOptions: { color: '#aa3bff' } },
        rectangle: { shapeOptions: { color: '#aa3bff' } },
        // markers/circles disabled: markers need icon-asset wrangling under
        // bundlers, and circles aren't valid GeoJSON — not worth it for a PoC
        marker: false,
        circle: false,
        circlemarker: false,
      },
      edit: { featureGroup: drawnItems },
    })
    map.addControl(drawControl)

    // Fires when the user finishes a shape. Convert to GeoJSON, queue it —
    // from here it's just another record: sync, retry, backoff all apply.
    map.on(L.Draw.Event.CREATED, async (event) => {
      const layer = (event as L.DrawEvents.Created).layer
      drawnItems.addLayer(layer)

      const geojson = (layer as L.Polyline).toGeoJSON()
      await enqueue('annotation', geojson)
      window.dispatchEvent(new Event(QUEUE_CHANGED))
      setMessage(
        navigator.onLine
          ? `${geojson.geometry.type} queued — sync engine will upload it`
          : `Offline — ${geojson.geometry.type} queued as pending`,
      )
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <div className="map-view">
      <p className="hint">
        Pan/zoom while online to cache tiles for this area. Draw a line or polygon with the
        toolbar — the GeoJSON goes into the same offline queue as forms and photos.
      </p>
      <div ref={containerRef} className="map-container" />
      {message && <p className="form-message">{message}</p>}
    </div>
  )
}
