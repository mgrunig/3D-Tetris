# 3D Tetris

Tetris in einem echten dreidimensionalen Schacht. Steine lassen sich um alle drei Achsen drehen, und statt Linien verschwinden komplett gefüllte Schichten. Umgesetzt mit three.js, Klänge und Musik werden per WebAudio zur Laufzeit erzeugt.

## Sofort spielen

Online: **https://mgrunig.github.io/3D-Tetris/**

[`dist/3D-Tetris.html`](dist/3D-Tetris.html) enthält das komplette Spiel in einer Datei. Herunterladen, doppelklicken, spielen, auch ohne Internet. Diese Datei kann beliebig weitergegeben werden.

## Entwickeln

Benötigt wird nur Node.js, für den lokalen Server ist nichts zu installieren.

```
npm start
```

Danach http://localhost:5173 öffnen. Ein Doppelklick auf `index.html` im Hauptordner genügt nicht, weil Browser JavaScript Module nur über einen Webserver laden. GitHub Pages veröffentlicht jeden Push auf `main` automatisch.

Nach Änderungen am Code wird die Einzeldatei so neu erzeugt:

```
npm install
npm run build
```

`npm test` prüft die Spiellogik.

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
