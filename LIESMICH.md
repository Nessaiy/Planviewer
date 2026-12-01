# Planviewer

Mit dem Planviewer kann man DWG/DXF- und PDF-Pläne (2D) sowie IFC-Modelle (3D) ansehen, messen und beschriften.
Ingenieurbüro Kuhlmann GbR – Version 0.0.3

## Ohne Installation (empfohlen, keine Admin-Rechte)

1. Den gebauten Ordner `dist\Planviewer` (siehe „Selbst bauen“) an einen Ort kopieren, auf den alle zugreifen können, z. B. `D:\Programme\Planviewer`.
2. `Planviewer.exe` starten bzw. allen Benutzern eine Verknüpfung darauf geben. Die Dateien im Ordner müssen zusammenbleiben.
3. Optional pro Benutzer: `Dateizuordnung_einrichten.bat` ausführen. Danach erscheint bei .dwg, .dxf, .ifc und .pdf „Mit Planviewer öffnen“ im Rechtsklick-Menü. Mit `Dateizuordnung_entfernen.bat` lässt sich das rückgängig machen.
4. Für ein Update den Ordner austauschen, während Planviewer nirgends geöffnet ist.

## Installation mit Installer (Alternative, Admin-Rechte nötig)

Den Installer baut `npm run build:installer` (Ergebnis in `dist\`).


1. `Planviewer-Setup-0.0.2.exe` als Administrator ausführen. Auf dem RDS-Server am besten vorher `change user /install` eingeben und danach `change user /execute`.
2. Das Programm wird für alle Benutzer nach `C:\Program Files\Planviewer` installiert. Dabei werden eine Startmenü-Verknüpfung und optional eine Desktop-Verknüpfung angelegt.
3. Bei der Option „Dateizuordnung“ erscheint Planviewer bei .dwg/.dxf/.ifc/.pdf unter „Öffnen mit“ und im Rechtsklick-Menü als „Mit Planviewer öffnen“.
   Bestehende Standardprogramme wie AutoCAD oder ViCADo werden **nicht** überschrieben. Planviewer wird nur für Endungen eingetragen, die noch kein Programm haben.
4. Für ein Update einfach den neuen Installer ausführen. Planviewer muss dabei bei allen Benutzern geschlossen sein.

Die Benutzereinstellungen (zuletzt geöffnete Dateien, Einheiten, Fensterposition) liegen pro Benutzer unter `%APPDATA%\Planviewer`.

## Funktionen

| | 2D (DWG/DXF, PDF) | 3D (IFC) |
|---|---|---|
| Darstellung | Modellbereich, Layer ein/aus, Texte, Schraffuren, Blöcke, Bemaßungen | Bauteile, Körperkanten, Schnittebene, Parallel/Perspektive |
| Ebenen | **Ebene finden** (E): Linie/Text/Schraffur anklicken → Ebene anzeigen, ausblenden oder allein zeigen; Umschalt+Klick blendet sofort aus, Strg+Z blendet wieder ein | Geschosse, Bauteiltypen, einzelne Bauteile ausblenden/isolieren |
| Navigation | Mausrad = Zoom, Ziehen = Verschieben | Ziehen = Drehen, rechte Taste = Verschieben, Doppelklick = Drehpunkt |
| Fang | Endpunkt, Mitte, Zentrum, Schnittpunkt, Lot, Quadrant, Nächster | Ecke, Kantenmitte, Kante, Fläche |
| Messen | Strecke (ΔX/ΔY), Kette, Winkel, Fläche | Strecke (ΔX/ΔY/ΔZ, Neigung), Kette, Winkel, Fläche |
| Beschriften | Notiz mit Pfeil, Revisionswolke, Bemerkung zu jeder Messung | ebenso |
| Verschieben | Messung anklicken, dann **Umschalt+Ziehen** oder **Umschalt+Pfeiltasten** (mit Strg größere Schritte). Bemaßungen werden parallel versetzt (mit Hilfslinien), bei Winkel/Fläche wandert die Beschriftung, Notiztext und Wolke werden verschoben | ebenso |
| Info | – | Eigenschaften, Psets, Mengen, Geschosse, Bauteiltypen, Ausblenden/Isolieren |

### PDF-Pläne

- **Maßstab:** Unten rechts den Maßstab eintragen, z. B. 50 für 1:50. Steht im Plankopf genau ein Maßstab („M 1:50“), wird er automatisch vorgeschlagen. Das bitte prüfen!
  Bei Plänen, die „auf Seite eingepasst“ gedruckt wurden, besser **Kalibrieren**: zwei Punkte einer bekannten Strecke anklicken (z. B. eine Bemaßung im Plan) und die wahre Länge eingeben.
  Ohne Maßstab werden die Werte als Papiermaß angezeigt, mit dem Zusatz „(Papier)“.
- **Fang:** Bei PDFs aus CAD-Programmen rastet der Fang auf die Vektorlinien ein (Endpunkt, Mitte, Schnittpunkt, Lot). Gescannte Pläne haben keine Linien, dort misst man ohne Fang.
- **Ebenen:** Enthält die PDF Ebenen, lassen sie sich wie bei DWG ein- und ausblenden, auch mit „Ebene finden“ (bei PDF nur über Linien, nicht über Texte).
- **Mehrere Seiten:** Blättern geht oben rechts oder mit Bild↑/Bild↓. Jede Seite hat ihren eigenen Maßstab, und Messungen gehören immer zu ihrer Seite.

Mit Strg+S werden die Messungen **und die ausgeblendeten Ebenen** (3D: ausgeblendete Geschosse, Typen und Bauteile; PDF: zusätzlich die Maßstäbe und die zuletzt gezeigte Seite) neben der Plandatei als `<Dateiname>.planviewer.json` gespeichert. Beim nächsten Öffnen wird beides automatisch wiederhergestellt.
Die Ansicht samt Messungen lässt sich als Bild in die Zwischenablage kopieren (für Word oder E-Mail) oder als PNG speichern. Die Messliste kann als Tabelle für Excel kopiert werden.

F1 im Programm zeigt alle Tastenkürzel.

## Bekannte Grenzen

- **DWG** wird mit LibreDWG gelesen. Das deckt die Formate R13 bis 2018 ab, das ist auch das aktuelle Format von AutoCAD 2018–2026. Sehr exotische Objekte werden nicht dargestellt, zum Beispiel Proxy-Objekte, ACAD-Tabellen, 3D-Volumenkörper, Bilder und Wipeouts.
  Falls eine DWG gar nicht aufgeht, hilft ein Export als DXF.
- Angezeigt wird der **Modellbereich**. Layouts bzw. der Papierbereich werden noch nicht dargestellt.
- Linienstärken werden nicht angezeigt (alle Linien dünn).
- Wenn eine DWG/DXF keine Einheit enthält, nimmt Planviewer mm an. Die Einheit ist unten rechts umstellbar.
- IFC-Koordinaten werden zur Darstellung in den Ursprung verschoben. Längen, Winkel und Flächen bleiben davon unberührt.

## Selbst bauen

1. Einmalig **Node.js LTS** installieren (https://nodejs.org).
2. `build_exe.bat` doppelklicken. Beim ersten Mal lädt das Skript die Bibliotheken und Electron aus dem Internet (einige hundert MB in `node_modules`). Die Ordner `node_modules` und `dist` werden für Dropbox auf „ignorieren“ gesetzt.
3. Ergebnis: `dist\Planviewer\Planviewer.exe`. Den **ganzen Ordner** `dist\Planviewer` auf den Terminalserver kopieren.

Die Versionsnummer steht in `package.json` („version“). Die Bauzeit wird automatisch in die Titelleiste geschrieben.
`start_dev.bat` startet das Programm direkt aus dem Quellcode, ohne EXE (zum schnellen Testen).
Bei merkwürdigen Fehlern hilft es, `node_modules` zu löschen und neu zu bauen.

### Was ist eigener Code, was sind Bibliotheken?

Eigener Code (das sollte geprüft werden): `src\`, `app\`, `build.mjs`, `tools\`, `build\` (Installer-Skripte, Dateizuordnung).
Alles andere kommt als fertige Bibliothek über npm. Die genauen Versionen sind in `package.json` und `package-lock.json` festgelegt.

### Aufbau

```
app/main.cjs        Hauptprozess (Fenster, Dateien öffnen/speichern, Zwischenablage)
app/preload.cjs     Schnittstelle Hauptprozess ↔ Oberfläche
src/app.js          Oberfläche, Werkzeuge, Panels
src/cad2d.js        DWG/DXF → 2D-Szene (Linien, Bögen, Texte, Schraffuren, Blöcke, Fangpunkte)
src/viewer2d.js     2D-Darstellung (Canvas) und Objektfang
src/viewerpdf.js    PDF-Darstellung (pdf.js), Vektorlinien für Fang, PDF-Ebenen
src/viewer3d.js     3D-Darstellung (three.js), IFC-Geometrie, Kanten, Fang, Schnitt
src/ifcinfo.js      IFC-Struktur und Eigenschaften
src/annotations.js  Messen und Beschriften (gemeinsam für 2D/3D)
build/              Symbol, Dateizuordnung (portable/*.bat), optionaler NSIS-Installer
build.mjs           bündelt src/ → app/renderer/
build_exe.bat       baut dist\Planviewer\Planviewer.exe
tools/              Hilfsskripte für den Bau (EXE-Symbol/Version, Ordner fertigstellen)
```

## Lizenzen

Planviewer nutzt LibreDWG (GPL-3.0), web-ifc (MPL-2.0), pdf.js (Apache-2.0), three.js (MIT), three-mesh-bvh (MIT) und Electron (MIT).
Wegen LibreDWG steht das Gesamtprogramm unter GPL-3.0. Für die Nutzung im Büro spielt das keine Rolle. Wer das Programm an Dritte weitergibt, muss ihnen auch den Quellcode zugänglich machen.
