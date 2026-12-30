# 3D Tetris

Tetris in einem echten dreidimensionalen Schacht. Steine lassen sich um alle drei Achsen drehen, und statt Linien verschwinden komplett gefüllte Schichten. Umgesetzt mit Three.js und Vite, Klänge und Musik werden per WebAudio zur Laufzeit erzeugt.

Direkt im Browser spielen: https://mgrunig.github.io/3D-Tetris/

## Starten

```sh
npm install
npm run dev
```

GitHub Pages veröffentlicht den Branch `main` direkt. Die `index.html` im Hauptverzeichnis ist der fertige Build und wird nicht von Hand bearbeitet, die Quelle liegt in `src/`. Nach Änderungen also `npm run build` ausführen und die neue `index.html` mit committen. Die CI schlägt fehl, wenn sie veraltet ist.

`npm run build` erzeugt `index.html`, eine einzelne Datei mit allem darin. Sie läuft per Doppelklick und auf jedem statischen Webserver. `npm test` prüft die Spiellogik.

## Steuerung

| Taste | Wirkung |
| --- | --- |
| Pfeiltasten | Verschieben, relativ zur Kamera (der gelbe Bodenpfeil zeigt die Richtung von ↑) |
| W / S | Kippen |
| A / D | Rollen |
| Q / E | Um die Hochachse drehen |
| Leertaste | Fallen lassen |
| Shift | Schneller sinken |
| C | Stein halten |
| Maus ziehen, Mausrad | Kamera drehen, zoomen |
| , und . | Kamera um 90 Grad drehen |
| V / R | Draufsicht / Kamera zurücksetzen |
| L | Farbe nach Schicht oder nach Stein |
| P oder Esc | Pause |
| M / N | Ton / Musik |

Auf Touch Geräten erscheinen Bildschirmtasten. Die Kamera folgt dem Finger, zwei Finger zoomen.

## Regeln

Eine Schicht gibt 100 Punkte, zwei 300, drei 600 und vier 1000, jeweils multipliziert mit dem Level. Aufeinanderfolgende Räumungen geben einen Kombobonus, ein komplett geleerter Schacht 1500 Punkte extra. Alle vier Schichten steigt das Level und damit die Fallgeschwindigkeit.

| Modus | Schacht | Steine |
| --- | --- | --- |
| Einstieg | 4 × 4 × 12 | 5 flache |
| Klassisch | 5 × 5 × 12 | 5 flache |
| Experte | 5 × 5 × 12 | 5 flache und 3 räumliche |

## Aufbau

`src/engine.js` enthält die gesamte Spiellogik ohne DOM und Rendering. `scene.js` zeichnet den Zustand, `input.js` übersetzt Eingaben, `audio.js` erzeugt den Klang, `hud.js` die Anzeigen, `autoplay.js` spielt die Vorführung hinter dem Menü, und `main.js` verbindet alles.
