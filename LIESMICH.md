# Planviewer

Mit dem Planviewer kann man DWG/DXF- und PDF-Pläne (2D) sowie IFC-Modelle (3D) ansehen, messen und beschriften.
Ingenieurbüro Kuhlmann GbR – Version 0.0.9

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
| Messen | Strecke mit 3 Klicks (Anfang, Ende, Lage der Maßlinie; Enter/Rechtsklick nach dem 2. Punkt = ohne Versatz) mit ΔX/ΔY, Kette, Winkel, Fläche | Strecke (ΔX/ΔY/ΔZ, Neigung), Kette, Winkel, Fläche |
| Beschriften | Notiz mit Pfeil, Revisionswolke, Bemerkung zu jeder Messung | ebenso |
| Verschieben | Messung anklicken, dann **Umschalt+Ziehen** oder **Umschalt+Pfeiltasten** (mit Strg größere Schritte). Bemaßungen werden parallel versetzt (mit Hilfslinien), bei Winkel/Fläche wandert die Beschriftung, Notiztext und Wolke werden verschoben | ebenso |
| Info | – | Eigenschaften, Psets, Mengen, Geschosse, Bauteiltypen, Ausblenden/Isolieren |

### PDF-Pläne

- **Maßstab:** Unten rechts den Maßstab eintragen, z. B. 50 für 1:50. Steht im Plankopf genau ein Maßstab („M 1:50“), wird er automatisch vorgeschlagen. Das bitte prüfen!
  Bei Plänen, die „auf Seite eingepasst“ gedruckt wurden, besser **Kalibrieren**: zwei Punkte einer bekannten Strecke anklicken (z. B. eine Bemaßung im Plan) und die wahre Länge eingeben.
  Ohne Maßstab werden die Werte als Papiermaß angezeigt, mit dem Zusatz „(Papier)“.
- **Fang:** Bei PDFs aus CAD-Programmen rastet der Fang auf die Vektorlinien ein (Endpunkt, Mitte, Schnittpunkt, Lot). Gescannte Pläne haben keine Linien, dort misst man ohne Fang.
- **Ebenen:** Enthält die PDF Ebenen, lassen sie sich wie bei DWG ein- und ausblenden, auch mit „Ebene finden“ (bei PDF nur über Linien, nicht über Texte).
- **Inhalt:** Der Reiter „Inhalt“ links zeigt die Kapitel bzw. Lesezeichen des PDF als aufklappbaren Baum, mit Seitenbezeichnung. Ein Klick springt zur Seite bzw. Stelle, das aktuelle Kapitel ist markiert. PDFs ohne Kapitel bekommen eine Seitenliste. Externe Links in Lesezeichen werden nicht geöffnet.
- **Anmerkungen:** Kommentare aus Acrobat, Bluebeam usw. (Notizen, Textfelder, Wolken/Rechtecke, Linien, Markierungen, Stempel, Freihand) stehen ebenfalls im Reiter „Inhalt“, mit Seite, Verfasser, Datum und Text. Antworten und Status („Angenommen“ usw.) erscheinen eingerückt darunter.
  - Ein Klick springt zur Anmerkung und hebt sie kurz orange hervor. Fährt man im Plan mit der Maus über eine Anmerkung, erscheint ihr Text.
  - Filter „nur diese Seite“, Suche nach Text oder Verfasser, „kopieren“ als Tabelle (z. B. als Rückfrageliste in Excel/Word).
  - „im Plan anzeigen“ blendet die Anmerkungen aus, wenn sie Planinhalte verdecken.
  - Die Anmerkungen werden nur gelesen, nicht verändert. Eigene Notizen und Wolken macht man wie bisher mit den Planviewer-Werkzeugen.
- **Mehrere Seiten:** Blättern geht oben rechts mit ◀ ▶, über die Seitenzahl (eintippen + Enter) oder mit Bild↑/Bild↓. Jede Seite hat ihren eigenen Maßstab, und Messungen gehören immer zu ihrer Seite.

### Mehrere Dateien (Tabs)

- Unter der Werkzeugleiste steht eine **Tableiste**, jede geöffnete Datei hat einen eigenen Tab. Man kann DWG, DXF, PDF und IFC beliebig mischen.
- Im Öffnen-Dialog lassen sich **mehrere Dateien auf einmal** wählen, auch per Ziehen & Ablegen. „Mit Planviewer öffnen“ aus dem Explorer hängt die Datei als neuen Tab an das laufende Fenster an.
- Jeder Tab behält seine Ansicht, Ebenen, Messungen, Maßstäbe, Seite und Rückgängig-Liste. Ein ● im Tab zeigt ungespeicherte Änderungen. Beim Schließen eines Tabs oder des Fensters fragt der Planviewer nach.
- Tastenkürzel: Strg+Tab bzw. Strg+Bild↓/↑ wechselt den Tab, Alt+1…9 springt direkt zu einem Tab, Strg+W (oder mittlere Maustaste auf dem Tab) schließt.
- Ist eine Datei schon offen, wird beim erneuten Öffnen nur zu ihrem Tab gewechselt.

### Als PDF speichern (Strg+Umschalt+S)

- **Bei PDF-Plänen** entsteht eine **Kopie** des Plans, z. B. „Grundriss EG - Anmerkungen.pdf“. Darin stehen eure Strecken, Ketten, Winkel, Flächen, Notizen und Wolken als **echte PDF-Kommentare**, so wie sie im Planviewer aussehen (Farbe, Lage, verschobene Maßlinien).
  - In Acrobat, Bluebeam, Edge usw. erscheinen sie in der Kommentarliste mit Verfasser (Windows-Benutzername), Datum und Text. Der Empfänger kann darauf antworten oder sie abhaken.
  - Das **Original wird nie überschrieben**. Wer es im Speichern-Dialog trotzdem auswählt, bekommt eine Meldung.
  - Geschützte (verschlüsselte) PDFs lassen sich nicht ergänzen. Dann kommt ein Hinweis.
- **Bei DWG/DXF/IFC** wird die aktuelle Ansicht samt Messungen als A3-PDF gespeichert.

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
src/pdfexport.js    PDF-Export: Messungen als PDF-Kommentare (pdf-lib), Ansicht als PDF
src/viewer3d.js     3D-Darstellung (three.js), IFC-Geometrie, Kanten, Fang, Schnitt
src/ifcinfo.js      IFC-Struktur und Eigenschaften
src/annotations.js  Messen und Beschriften (gemeinsam für 2D/3D)
build/              Symbol, Dateizuordnung (portable/*.bat), optionaler NSIS-Installer
build.mjs           bündelt src/ → app/renderer/
build_exe.bat       baut dist\Planviewer\Planviewer.exe
tools/              Hilfsskripte für den Bau (EXE-Symbol/Version, Ordner fertigstellen)
```

## Sicherheit und Datenschutz

- **Keine Netzwerkverbindungen im Betrieb.** Planviewer hat keine Update-Funktion, keine Telemetrie und keine Absturzberichte. Die Oberfläche lädt keine Inhalte aus dem Internet. Eine Content-Security-Policy blockiert zusätzlich jeden Netzwerkzugriff aus der Oberfläche, auch durch die Bibliotheken. Links in PDFs werden nicht geöffnet, JavaScript in PDFs wird nicht ausgeführt, externe Referenzen in DWG und IFC werden nicht nachgeladen.
- **Abgeschottete Oberfläche:** Electron-Sandbox, contextIsolation, kein Node.js in der Oberfläche, keine neuen Fenster, keine Navigation weg von der eigenen Seite.
- **Dateizugriff nur über den Hauptprozess, und nur eingeschränkt:**
  - Lesen ist nur für .dwg/.dxf/.ifc/.pdf erlaubt.
  - Messungen werden nur neben Dateien gespeichert, die im selben Fenster geöffnet wurden.
  - Bilder und PDFs werden nur dorthin gespeichert, wo der Benutzer es im Speichern-Dialog auswählt. Geöffnete Originale werden dabei nie überschrieben.
- **Was lokal gespeichert wird:**
  - `%APPDATA%\Planviewer`: Einstellungen, Liste der zuletzt geöffneten Dateien und der übliche Chromium-Zwischenspeicher
  - neben den Plänen die `*.planviewer.json` mit den Messungen
- **Registry:** Einträge gibt es nur über die Dateizuordnungs-Skripte bzw. den Installer, und zwar nur für „Öffnen mit“ und das Kontextmenü. Kein Autostart, keine Dienste.
- **Internet nur beim Bauen:** npm lädt die Bibliotheken aus der npm-Registry, electron-builder lädt Electron von GitHub. Die Versionen sind in `package.json`/`package-lock.json` fest vorgegeben.

## Lizenzen

Planviewer nutzt LibreDWG (GPL-3.0), web-ifc (MPL-2.0), pdf.js (Apache-2.0), pdf-lib (MIT), three.js (MIT), three-mesh-bvh (MIT) und Electron (MIT).
Wegen LibreDWG steht das Gesamtprogramm unter GPL-3.0. Für die Nutzung im Büro spielt das keine Rolle. Wer das Programm an Dritte weitergibt, muss ihnen auch den Quellcode zugänglich machen.
