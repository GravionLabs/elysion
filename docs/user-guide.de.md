# Benutzerhandbuch

So benutzt du Elysion (auf Englisch: [User guide](./user-guide.md)): Boards und Räume, gemeinsam auf einer Zeichenfläche arbeiten, teilen, zu
früheren Versionen zurückgehen und einen Workshop mit Agenda, Timer und Punkte-Abstimmung leiten. Wie du Elysion betreibst, steht unter
[self-hosting](./self-hosting.md) (englisch), die Demo im [README](../README.md#demo). Die Bildschirmfotos stammen aus der Demo mit zwei
Personen, `guest` und `dev`, die an einem Retrospektive-Board arbeiten; sie zeigen die englische Oberfläche.

Um Elysion ohne Installation auszuprobieren, öffne die [Live-Demo](https://gravionlabs.github.io/elysion/demo/). Sie enthält Boards und Räume, Vorlagen, Zeichnen mit Bildern, Punkte-Abstimmung und Timer, Versionen und das Teilen mit erfundenen Personen, auf Englisch und Deutsch; angemeldet bist du als erfundene Person. Ihre Daten bleiben in deinem Browser. Verwaltung, Audit-Log, Webhooks, Zugriffstokens und die Zusammenarbeit mit anderen Menschen fehlen.

## Anmelden

Öffne Elysion im Browser (in der Demo <http://localhost>). Du wirst zur Anmeldeseite des Identity-Providers (Keycloak) geleitet; die Demo hat
die Benutzer `dev`, `dev1` und `dev2`, das Passwort ist der Benutzername. Wer zu einem Board oder Raum per E-Mail-Adresse hinzugefügt werden
soll, muss sich vorher einmal angemeldet haben.

## Mit einer Einladung registrieren

Jemand kann dir einen Link schicken, der dich in ein Board oder einen Raum lässt (siehe [Ein Board teilen](#ein-board-teilen)). Öffne ihn: Wenn
du nicht angemeldet bist, bietet die Seite **Anmelden** und **Konto anlegen** an. Hast du ein Konto, melde dich an. Hast du keines, fragt
**Konto anlegen** nach Vorname, Nachname, E-Mail-Adresse und einem Passwort mit mindestens 8 Zeichen; danach meldest du dich mit dem neuen Konto
an und landest auf dem Board oder im Raum des Links. Einen anderen Weg zur Registrierung gibt es nicht: Ohne gültigen Link kann niemand ein Konto
anlegen. Eine Adresse, die schon ein Konto hat, wird abgelehnt (melde dich stattdessen damit an). Ein abgelaufener, widerrufener oder ausgeschöpfter Link
sagt das: Bitte um einen neuen. Wo der Betreiber die Registrierung nicht eingeschaltet hat (etwa wenn sich alle mit einem Firmenkonto anmelden),
sagt das Formular das.

## Sprache

Elysion öffnet sich in der Sprache, die der Browser anfordert (Deutsch oder Englisch, sonst Englisch). Zum Wechseln öffne das Menü unter deinem
Namen oben rechts und wähle **English** oder **Deutsch**; die Seite wird neu geladen, die Wahl wird im Browser gemerkt und gilt für alle Seiten.
Die Adresse ändert sich dabei nicht.

## Boards und Räume

![Die Übersicht der Boards](images/01-boards.png)

Die Startseite listet **deine Boards**: die selbst erstellten und die mit dir geteilten. Eine Karte zeigt ein kleines Bild des Boards (es entsteht,
wenn jemand, der es bearbeiten darf, es zuletzt verlassen hat; bis dahin die Initialen des Boards), seinen Namen und das Datum der letzten Änderung am Inhalt (oder das Erstellungsdatum, wenn er nie gespeichert wurde); der Raum,
in dem es liegt, steht als kleines Etikett dabei.

- Beim ersten Mal steht in der Liste ein Board **Willkommen bei Elysion** (sofern dein Betreiber das nicht abgeschaltet hat), das Haftnotizen, die
  Abstimmung und den Timer zeigt; lösche es wie jedes andere.
- **Neues Board** öffnet ein Formular mit dem Namen und **Starten mit**: ein leeres Board oder eine Vorlage (Brainstorming, Kanban,
  Retrospektive, Willkommen bei Elysion, die [Workshop-Vorlagen](#vorlagen) und eigene).
- Die **Suche** (mit `/` springst du hinein) zeigt die Boards, deren Name enthält, was du tippst; die Suche steht in der Adresse und überlebt
  ein Neuladen. **Sortieren nach** ordnet die Liste nach neuesten, Name, zuletzt geöffnet oder zuletzt geändert; der Browser merkt sich deine Wahl.
- **Zuletzt geöffnet** zeigt über der Liste die sechs Boards, die du zuletzt geöffnet hast, sobald die Liste mehr als 12 Boards hat (nicht in
  einem Raum und nicht während der Suche).
- Der **Stern** auf einer Karte (oder in der Kopfleiste eines Boards) macht das Board zum **Favoriten**: Es erscheint links unter
  **Favoriten** und steht in der Liste aller Boards ganz oben. Deine Sterne siehst nur du.
- Auf einer Karte **verschieben**, **duplizieren** und **löschen** die Symbole in der Ecke das Board (Löschen fragt vorher nach und lässt sich
  nicht rückgängig machen).
- **Räume** (die Liste links) sind gemeinsame Bereiche für die Boards eines Teams. **+ Neuer Raum** legt einen an; die Seite des Raums hat
  **Umbenennen**, **Mitglieder** und **Raum löschen**. Alle in einem Raum können seine Boards öffnen, mit ihrer Rolle im Raum (Eigentümer,
  Bearbeiter oder Betrachter); ein Board lässt sich auch allein mit Personen teilen. Ziehe eine Karte auf einen Raum oder nimm das Verschieben-Symbol,
  um ein Board hineinzulegen.

![Ein Raum mit seinen Boards](images/04-room.png)

![Das Formular für ein neues Board mit den Vorlagen](images/02-new-board.png)

## Die Einführung

Wenn du dein Beispielboard zum ersten Mal öffnest, bietet eine Karte an, dich herumzuführen. **Einführung starten** beginnt sie,
**Nicht jetzt** schließt das Angebot für immer. Du probierst jedes Werkzeug auf dem Board selbst aus; die Karte sagt, was zu tun ist, ein
Ring markiert das Bedienelement, und die Karte geht weiter, wenn du es getan hast. **Überspringen** geht ohne den Schritt weiter,
**Beenden** (oder Escape in der Karte) hört auf. Die Schritte:

1. Eine Haftnotiz hinzufügen.
2. Ihren Text ändern.
3. Die Notiz und die Ansicht verschieben.
4. Zwei Notizen verbinden (ist nur eine Notiz auf dem Board, füge zuerst eine weitere hinzu).
5. Einen Timer starten. Die anderen auf dem Board sehen ihn auch.
6. Eine Abstimmung ausprobieren: Notizen auswählen, sie starten, eine Stimme abgeben und sie beenden. Solange sie offen ist, kann
   niemand das Board ändern.
7. Andere mit **Teilen** einladen (nur für Eigentümer des Boards; andere haben sechs Schritte).

Am Ende kannst du ein eigenes Board anlegen. Nach einem Neuladen geht es in diesem Browser an derselben Stelle weiter. Um die Einführung
noch einmal zu sehen oder sie auf einem beliebigen Board zu starten, das du bearbeiten darfst, öffne das Canvas-Menü (`⋯`) und wähle
**Einführung starten** unter **Hilfe**. Sie beginnt beim ersten Schritt, auch während sie läuft. Der Eintrag ist gesperrt, solange eine
Abstimmung offen ist, und Betrachter haben ihn nicht.

## Das Board

![Das Board mit Kopfleiste und Werkzeugleiste](images/03-board.png)

Ein Board ist eine endlose Zeichenfläche (gezeichnet von [Excalidraw](https://excalidraw.com)), die alle darauf gleichzeitig bearbeiten.
**Verbunden** in der Kopfleiste heißt, dass deine Änderungen gesendet werden; bricht die Verbindung ab, verbindet sich Elysion selbst neu und
führt zusammen, was inzwischen geschah.

**Kopfleiste, von links:** _Alle Boards_, der Name des Boards (Klick zum Umbenennen), der Favoritenstern, der Verbindungsstatus; in der Mitte
**Timer**, **Abstimmung**, **Agenda** und **Präsentieren**; dann die Personen auf dem Board, **Teilen** (für Eigentümer), das Menü **Board** und
das Menü deines Kontos. Im Menü **Board** stehen **Importieren**, **Vorlagen**, **Exportieren**, **Bibliothek** und **Verlauf**; Betrachter
finden dort nur **Exportieren** und **Verlauf** und haben keinen Knopf **Präsentieren**. Das Menü deines Kontos, auf jeder Seite, enthält das
[Farbschema](#hell-und-dunkel), die Sprache, deine Zugriffstoken und **Abmelden**.

**Die Werkzeugleiste unten** hat Rückgängig und Wiederholen, die Hand (Ansicht verschieben), die Auswahl, Rechteck, Raute, Ellipse, Pfeil, Linie,
Freihandzeichnen, Text, die **Haftnotiz**, den [**Stempel**](#stempel), das Werkzeug **Rahmen** (oder Taste **F**; ziehe ein Rechteck um einen Teil des Boards, um einen Rahmen für
die Agenda und die Seiten eines PDF anzulegen), den Radierer, die Zoom-Knöpfe (verkleinern, die Zoomstufe, vergrößern, das Board ins Fenster
einpassen) und **Bild einfügen**. Ein Bild ist eine PNG-, JPEG-, GIF-, WebP- oder SVG-Datei bis 4 MB (ein Board fasst bis zu 200); wähle es, füge es
ein oder ziehe es auf das Board. **Mehrere Dateien auf einmal** liegen nebeneinander an der Stelle, an der du sie fallen lässt (Einfügen legt sie in
die Mitte dessen, was du siehst), jede höchstens halb so hoch wie dein Ausschnitt und im Seitenverhältnis erhalten, und sie sind ausgewählt, damit du
sie gemeinsam verschieben kannst. Ein SVG wird zuerst in ein Bild (PNG) umgewandelt. Die anderen sehen die Bilder einen Moment später, und nach einem
Neuladen sind sie noch da. Betrachter sehen die Bilder, können aber keine hinzufügen. Eine zu große Datei, eine andere Art oder eine zu viel wird mit
einer Meldung abgelehnt, die sie nennt, und bleibt nicht auf dem Board. Der Knopf `⋯` öffnet das Canvas-Menü, unter anderem mit den
Rastereinstellungen: **Raster anzeigen** (ein dezentes Punktraster im Hintergrund; `Strg+'` schaltet es um), **Am Raster ausrichten** (Elemente
richten sich an den Rasterpunkten aus, ob die Punkte sichtbar sind oder nicht), **An Objekten ausrichten** (beim Ziehen oder Skalieren rastet ein
Element an Kanten und Mitten der anderen ein, mit roten Hilfslinien) und die Rastergröße. Raster und Hilfslinien sind standardmäßig an und gehören
zum Board: Alle darauf sehen dieselben, und nur Bearbeiter ändern sie. Darunter stehen **Hilfe** und, für Bearbeiter, **Canvas leeren…**, das vorher nachfragt. Die kleine **Übersicht** unten links zeigt das ganze Board und den Teil, den
du siehst; klicke oder ziehe darin, um dorthin zu gelangen.

### Haftnotizen

![Die Farben der Haftnotizen](images/15-sticky-colors.png)

Der Knopf für Haftnotizen erzeugt eine Notiz in der aktuellen Farbe (oder drücke **N**). Der kleine Pfeil daneben öffnet die acht Farben: Gelb,
Orange, Rot, Pink, Lila, Blau, Türkis und Grün. Ein Doppelklick auf eine Notiz lässt dich darin schreiben. Notizen, Formen und Pfeile funktionieren
wie in Excalidraw: Ziehen verschiebt, die Anfasser ändern die Größe, und links erscheint das Eigenschaftenfeld, sobald etwas ausgewählt ist.

Sind nur Haftnotizen ausgewählt, steht statt des Felds eine kleine Leiste mit den acht Farben neben ihnen: Ein Klick färbt alle ausgewählten Notizen
um (**Rückgängig** nimmt das in einem Schritt zurück). Unter den Farben stehen die Schriftgrößen **S, M, L, XL**, die den Text aller ausgewählten
Notizen ändern, **Duplizieren** (wie Strg+D oder Cmd+D) und **Löschen** (wie die Entf-Taste). **Weitere Optionen** (`⋯`) öffnet das Feld für
diese Auswahl.

### Namen von Feldern

Ein Bereich oder Feld eines Boards, etwa die Teile einer Workshop-Vorlage, kann einen eigenen Namen haben. Wähle ein Rechteck, eine
Ellipse, eine Raute, einen Rahmen oder einen Text aus (eine Form mit Text darin zählt als eines), öffne das Canvas-Menü (`⋯`) und wähle
**Feldname …**. Gib den Namen ein (1 bis 120 Zeichen) und drücke die Eingabetaste oder **Speichern**; Esc oder **Abbrechen** lässt ihn,
wie er war, und **Entfernen** nimmt ihn weg. **Rückgängig** nimmt eine Änderung zurück. Zwei Felder dürfen gleich heißen; der
Dialog sagt es dir, Groß- und Kleinschreibung und Leerzeichen um `/` zählen dabei nicht. Der Name bleibt beim Element, auch in Kopien,
Vorlagen und `.excalidraw`-Dateien. Betrachter haben den Eintrag nicht, und während einer offenen Abstimmung ist er gesperrt.

Im selben Dialog kann ein Feld eine **Bedeutung** bekommen, damit ein Programm, das das Board liest, weiß, wofür es da ist, egal wie
ein Team es nennt: **Keine**, **Maßnahme** oder **Frühere Maßnahme**. Ist eine gewählt, wähle auch den **Teil** (bei einer Maßnahme:
**Was**, **Wer**, **Bis wann** oder **Erfolg**; bei einer früheren Maßnahme: **Was**, **Wer**, **Stand** oder **Wirkung**) und die
**Nummer**, 1 bis 100: Felder mit derselben Nummer gehören zusammen, etwa das Was und das Wer einer Maßnahme. Der Dialog schlägt die
niedrigste Nummer vor, die dieser Teil auf dem Board noch nicht hat, und sagt dir, wenn ein anderes Element dieselbe Bedeutung,
denselben Teil und dieselbe Nummer hat; speichern kannst du trotzdem. Ein Feld kann einen Namen, eine Bedeutung, beides oder nichts
haben. **Speichern** schreibt beides und **Entfernen** nimmt beides weg, jeweils als ein Schritt für **Rückgängig**. Eine Bedeutung
bleibt wie ein Name beim Element, und für Betrachter und offene Abstimmungen gelten dieselben Grenzen.

**Feldnamen anzeigen** im Canvas-Menü zeigt die Namen als kleine Etiketten an der linken oberen Ecke ihrer Elemente. Der Schalter ist
anfangs aus und gilt nur für dich und diesen Besuch: Niemand sonst sieht es, und nach dem Neuladen ist er wieder aus. Ein langer Name wird
gekürzt; halte die Maus über das Etikett, um ihn ganz zu lesen. Auch ein Feld mit einer Bedeutung hat ein Etikett, das sie zeigt, etwa
**Maßnahme 1: Wer**, gefolgt vom Namen, falls es einen gibt. Ein Name, oder eine Bedeutung mit Teil und Nummer, der mehr als einmal auf
dem Board steht, ist mit **⧉ doppelt** markiert. Ein Klick auf ein Etikett oder die Eingabetaste darauf öffnet den Dialog **Feldname**, auch für ein gesperrtes Element, etwa einen
Bereich einer Vorlage; es bleibt gesperrt und an seinem Platz. Betrachter, und während einer offenen Abstimmung alle, können die Etiketten
nur lesen. Weit herausgezoomt (unter 30 %) oder bei sehr vielen Namen im Bild werden nur so viele Etiketten gezeigt, dass sie sich nicht
verdecken. Die Etiketten sind nicht Teil von PNG-, SVG- oder PDF-Exporten, Board-Vorschauen und Minimap.

### Stempel

Ein Stempel ist ein kleines Symbol, mit dem du antwortest: ein Smiley, ein Daumen, ein Herz, ein Stern, ein Häkchen. Der Stempel-Knopf neben der
Haftnotiz zeigt den aktuellen Stempel (anfangs 👍). Drücke ihn, und der Stempel folgt der Maus: **Jeder Klick und jedes Tippen auf das Board setzt
einen**, bis du aufhörst. Der kleine Pfeil öffnet die 16 Stempel; wählst du einen, stempelst du damit weiter, und dieser Browser merkt ihn sich.

Beim Stempeln kannst du die Ansicht weiterhin mit zwei Fingern, dem Mausrad oder der Leertaste verschieben und zoomen. Die **Eingabetaste** setzt einen
Stempel in die Mitte dessen, was du siehst, es geht also auch ohne Maus. Mit einem weiteren Klick auf den Knopf, mit **Esc** oder einem anderen
Werkzeug hörst du auf. Ein Stempel liegt obenauf und ist an nichts darunter gebunden: Mit dem Auswahlwerkzeug kannst du ihn verschieben, kopieren und
löschen, und **Rückgängig** nimmt einen Stempel nach dem anderen zurück. Betrachter haben keinen Stempel-Knopf, und während einer Abstimmung kann
niemand stempeln.

### Dinge verbinden

Fahre über eine Form, um ihre Verbindungspunkte zu sehen, und ziehe von einem zu einer anderen Form: Der Pfeil bleibt angehängt, wenn die Formen
sich bewegen. Wähle genau zwei Formen aus, dann erscheint der Knopf **Verbinden**, der sie verbindet.

### Einander sehen

![Der Cursor einer anderen Person](images/06-presence.png)

Jede Person auf dem Board hat eine Farbe. Du siehst **ihren Cursor mit ihrem Namen** und ihre Initialen neben **Teilen** in der Kopfleiste
(höchstens drei, danach eine Zahl). Änderungen verschiedener Personen werden ohne Konflikte zusammengeführt, auch wenn zwei gleichzeitig dasselbe
Board bearbeiten.

### Folgen und präsentieren

**Folge** jemandem, indem du seine Initialen in der Kopfleiste anklickst: Deine Ansicht zeigt, was die Person sieht, und bewegt sich mit ihr, mit
einem Rahmen in ihrer Farbe und dem Hinweis **Du folgst &lt;Name&gt; — Esc zum Beenden**. Drücke **Esc**, oder verschiebe oder zoome selbst, um
aufzuhören.

**Präsentieren** (Eigentümer und Bearbeiter) nimmt alle mit. **Präsentation starten** in seinem Menü lässt alle auf dem Board deiner Ansicht
folgen, auch Betrachter. Jede Person kann mit **Esc**, Verschieben oder Zoomen aussteigen; der Hinweis **&lt;Name&gt; präsentiert** mit
**Präsentation folgen** holt sie zurück. Du beendest mit **Präsentation beenden** (ein Eigentümer kann die Präsentation jeder Person beenden und
danach eine eigene starten). **Alle zu mir holen** setzt die Ansicht aller einmal auf deine, ohne dass sie folgen.

### Wenn die Verbindung weg ist

Bricht die Verbindung zum Board ab, arbeite einfach weiter: Die Statusanzeige oben sagt **Offline**, und nach einigen Sekunden weist eine Leiste
darauf hin, dass deine Änderungen **auf diesem Gerät gesichert** und gesendet werden, sobald die Verbindung wieder da ist. Auch wenn du den Tab
dazwischen schließt oder neu lädst, sind sie noch da: Öffne das Board wieder, wenn du online bist, dann werden sie gesendet. Lässt der Browser
Elysion nichts speichern (manche private Fenster, blockierter Speicher), sagt die Leiste stattdessen, dass deine Änderungen **nur erhalten bleiben,
solange dieser Tab geöffnet ist**: Schließe ihn nicht, lade ihn nicht neu und verlasse das Board nicht, bevor die Verbindung wieder da ist. Solange
solche Änderungen warten, fragt der Browser nach, bevor der Tab geschlossen wird. Ist die Verbindung wieder da, sagt die Leiste, wie viele
Änderungen gesendet wurden; haben zwei Personen dasselbe geändert, werden die Änderungen ohne Rückfrage zusammengeführt. Nach fünf Minuten bietet
die Leiste **Kopie herunterladen** an, falls du lieber selbst eine Datei behalten willst. Die Kopie auf deinem Gerät wird beim Abmelden gelöscht;
melde dich auf einem gemeinsam genutzten Rechner ab, wenn du fertig bist.

Ein Bild, das du ohne Verbindung einfügst, bleibt auf deinem Board und wird hochgeladen, sobald die Verbindung wieder da ist; bis dahin sehen die
anderen an seiner Stelle einen Platzhalter. Dasselbe gilt, wenn das Hochladen trotz Verbindung vorübergehend scheitert: Elysion sagt es und versucht
es erneut. Auch ein Bild, das noch wartet, ist **auf diesem Gerät gesichert**: Wenn du den Tab neu lädst oder schließt, öffne das Board auf demselben
Gerät wieder, sobald du online bist; das Bild ist dann da und wird hochgeladen. Vom Gerät gelöscht wird es, sobald es hochgeladen ist, wenn du es
löschst und wenn du dich abmeldest. Lässt der Browser Elysion nichts speichern, geht ein wartendes Bild verloren, wenn du den Tab neu lädst oder
schließt, bevor es hochgeladen ist.

### Wenn Änderungen nicht gespeichert werden können

Elysion kann verbunden sein und das Board trotzdem nicht speichern können. Dann sagt eine Leiste **Änderungen an diesem Board werden momentan nicht
gespeichert.** Was du und die anderen zeichnen, kommt weiterhin bei allen auf dem Board an, und das Speichern wird von selbst erneut versucht. Verlass dich
nicht darauf, dass die Änderungen erhalten bleiben, bis die Leiste **Änderungen an diesem Board werden wieder gespeichert.** sagt. Wenn du lieber eine eigene
Kopie hast, exportiere das Board als Datei.

### Hell und dunkel

![Das dunkle Farbschema](images/16-dark.png)

Unter **Farbschema** im Menü deines Kontos (dein Name oben rechts, auf jeder Seite) wählst du **Hell**, **Dunkel** oder **System**. **System**,
markiert, solange du nichts gewählt hast, folgt der Einstellung deines Systems, auch während eine Seite offen ist. **Hell** und **Dunkel** werden
im Browser gemerkt. Im dunklen Schema ist die Zeichenfläche abgedunkelt, und Haftnotizen werden in den Farben der dunklen Palette gezeichnet (eine
gelbe Notiz bleibt gelb, in einem tiefen Ton). Die Farbe, die eine Notiz im Board hat, ändert sich nicht: Alle anderen sehen sie in ihrem eigenen
Schema.

### Die Formenbibliothek

![Die Formenbibliothek](images/14-library.png)

**Bibliothek** im Menü **Board** öffnet die Bibliothek von Excalidraw neben der Zeichenfläche. Sie ist anfangs leer: Wähle etwas auf dem Board aus,
um es hinzuzufügen, und klicke später ein Element an, um es wieder einzusetzen, oder drücke **Bibliotheken durchsuchen**, um eine öffentliche zu
installieren.

## Ein Board teilen

![Das Fenster zum Teilen](images/05-share.png)

**Teilen** (für Eigentümer) öffnet ein Fenster mit den Reitern **Zugriff**, **Verlauf** und bei einem Board **Webhooks**. Es öffnet sich auf **Zugriff**, wo steht, wer Zugriff hat. Tippe einen **Namen oder eine E-Mail-Adresse**: Die Personen, die sich bei Elysion angemeldet
haben und passen, werden gelistet (wähle mit den Pfeiltasten und Enter oder per Klick). Wähle eine **Rolle** und drücke **Hinzufügen**. Eine
vollständige E-Mail-Adresse, zu der niemand passt, lässt sich trotzdem hinzufügen, wenn sich diese Person einmal angemeldet hat:

| Rolle          | Darf                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| **Eigentümer** | Alles, auch das Board teilen und löschen                                                                      |
| **Bearbeiter** | Das Board ändern, Timer und Abstimmung benutzen, Vorlagen speichern                                           |
| **Betrachter** | Das Board ansehen, den anderen live folgen und in einer Abstimmung abstimmen; der Server lehnt sonst alles ab |

**Mit einem Link einladen** (unter der Liste) ist für Personen, die noch nicht in Elysion sind oder deren E-Mail du nicht hast. Wähle eine Rolle
(Betrachter oder Bearbeiter), wie lange der Link gilt (1 Stunde bis 30 Tage) und, wenn du magst, wie oft er benutzt werden darf, dann
**Link erstellen** und **Kopieren**. Die Adresse wird nur einmal gezeigt, gleich nach dem Erstellen. Wer sie öffnet, meldet sich an, tritt mit
der Rolle des Links bei (wer eine höhere Rolle hat, behält sie) und landet auf dem Board. Die Liste zeigt jeden aktiven Link mit Ablauf und Zahl
der Benutzungen; **Widerrufen** beendet ihn sofort. Ein Raum hat denselben Abschnitt und gibt Zugriff auf alle seine Boards.

Ein **Raum** lässt sich auch mit einer **Gruppe** teilen (etwa einer Abteilung aus der Anmeldung deiner Firma): Suche im Fenster **Mitglieder** des
Raums im Abschnitt **Gruppen** nach Namen, wähle eine Gruppe, gib ihr eine Rolle und drücke **Hinzufügen**. Alle in der Gruppe bekommen diese Rolle
auf jedem Board im Raum. Das Fenster eines Boards in einem Raum sagt dir, wer sonst über den Raum Zugriff hat.

**Verlauf** (ein Reiter des Fensters, für Eigentümer; nicht die [Versionen](#versionen-und-der-verlauf) des Boards) zeigt die letzten 20 Änderungen des
Boards oder Raums: wer wem welche Rolle gegeben hat, wer Zugriff genommen hat, welche Links erstellt, widerrufen oder benutzt wurden. Er wird erst
beim Öffnen geladen.

Ändere eine Rolle in der Liste oder **entferne** jemanden. Eine Person muss sich einmal bei Elysion angemeldet haben, bevor sie hinzugefügt werden
kann. Für ein ganzes Team nimm lieber einen Raum: Seine Mitglieder haben Zugriff auf alle seine Boards.

## Administration

Wer die Instanz administriert (die Rolle `elysion-admin` beim Identitätsanbieter), findet **Administration** im Menü unter dem eigenen Namen. Sie zeigt Namen, Zahlen und Rollen, nie, was auf einem Board steht.

- **Übersicht:** wie viele Personen, Gruppen, Räume und Boards es gibt und über welchen Identitätsanbieter man sich anmeldet.
- **Personen:** Suche nach Name oder E-Mail; ein Name öffnet die Räume und Boards, die die Person direkt hat, mit ihren Rollen.
- **Gruppen:** Eine _lokale_ Gruppe wird hier angelegt und gepflegt (**Neue Gruppe**, **Umbenennen**, Mitglieder hinzufügen und entfernen). Eine _verknüpfte_ Gruppe gehört dem Identitätsanbieter: Mit **Verknüpfen** bindest du eine lokale Gruppe über ihre ID an eine Gruppe des Anbieters, ihre Mitglieder folgen dann dem Anbieter, sobald sich jemand anmeldet; **Lösen** macht sie wieder lokal und behält die Mitglieder. **Löschen** sagt, wie viele Räume die Rolle verlieren, die die Gruppe ihnen gegeben hat. Hat dein Betreiber **Microsoft Graph** eingeschaltet, zeigt die Seite, wann die Gruppen zuletzt aus dem Verzeichnis gelesen wurden; eine verknüpfte Gruppe zeigt dann auch die Leute, die **auf ihre erste Anmeldung warten** (sie werden Mitglieder, sobald sie sich mit dieser Adresse anmelden).
- **Räume:** Name, Besitzer und Zahlen; keine Board-Namen.
- **Eine Person deaktivieren:** Öffne sie unter **Personen** und wähle **Deaktivieren…**. Sie wird ab dann überall abgewiesen, beim Hinzufügen nicht mehr
  angeboten und bleibt in den Mitgliederlisten als _deaktiviert_ stehen. Elysion kann das Konto beim Identitätsanbieter nicht abschalten: Tu das dort
  ebenfalls, sonst kann sich die Person dort weiter anmelden. **Reaktivieren** bringt alles zurück.
- **Übergeben:** Für eine deaktivierte Person, der Boards oder Räume gehören, gibt **Übergeben** alle an jemand anderen, der damit ihr Eigentümer wird; die
  Person, die gegangen ist, behält nichts, und du bekommst auch keine Rolle.
- **Zugriffstokens:** jedes persönliche Zugriffstoken der Instanz mit Besitzer, Bereichen und letzter Benutzung; **Widerrufen** beendet eines.
- **Webhooks:** Webhooks, die von jedem Board erfahren (höchstens 10, siehe [webhooks](./webhooks.md), englisch).
- **Audit:** wer Zugriff gegeben oder genommen hat, neueste zuerst, mit der Person, die es getan hat. Ein Klick auf ein Board, einen Raum, eine
  Gruppe oder eine Person in einer Zeile filtert danach; dazu lässt sich ein Zeitraum wählen. Ein Eintrag enthält IDs, Namen, Rollen und Zahlen, nie den
  Inhalt eines Boards. Einträge werden ein Jahr aufbewahrt (`AUDIT_RETENTION_DAYS`).

Alle anderen sehen unter dieser Adresse „Du bist kein Administrator“.

## Vorlagen

![Das Menü der Vorlagen](images/12-templates.png)

**Vorlagen** (im Menü **Board**) legt eine Vorlage auf das geöffnete Board: _Brainstorming_ (ein Thema in der Mitte), _Kanban_ (zu erledigen, in
Arbeit, fertig), _Retrospektive_ (gut gelaufen, zu verbessern, Maßnahmen), _Willkommen bei Elysion_ (kurze Notizen dazu, wie Elysion funktioniert).

Acht Workshop-Vorlagen bringen die Bereiche einer ganzen Sitzung mit, jeden in einem eigenen Rahmen:

- _Große Retrospektive_: acht Bereiche in 75 Minuten (Stimmung, alte Maßnahmen, Sammeln, Gewichten, Ursachen, Konsequenzen, Feedback).
- _Segelboot-Retrospektive_: Wind, Anker, Insel und Riffe, eine Retrospektive in Bildern, 60 Minuten.
- _Backlog Refinement_: Storys verstehen, schneiden und schätzen, bis sie bereit sind, 60 Minuten.
- _Sprint Planning_: Ziel, Kapazität, Auswahl und Plan für den nächsten Sprint, 90 Minuten.
- _Story Mapping_: vom Weg der Nutzer zum ersten Release, 120 Minuten.
- _Projekt-Kickoff_: Ziel, Rollen, Risiken und die ersten Schritte eines Projekts, 90 Minuten.
- _Post-mortem_: was geschah, warum, und was wir ändern, ohne Schuldzuweisung, 60 Minuten.
- _Architektur-Workshop_: Kontext, Qualitätsziele, Optionen und eine Entscheidung, 90 Minuten.

Auf einem leeren Board wird die Vorlage sofort hinzugefügt. Auf einem Board mit Inhalt wirst du zuerst gefragt, und bis zu
deiner Antwort ändert sich nichts:

- **Daneben hinzufügen** setzt die Vorlage rechts neben alles auf dem Board und bewegt deine Ansicht dorthin. Was auf dem
  Board war und seine Agenda bleiben, wie sie sind.
- **Board ersetzen** setzt die Vorlage an die Stelle des Inhalts, für alle auf dem Board, und ihre Agenda an die Stelle der
  Agenda des Boards.
- **Abbrechen** (oder Escape) ändert nichts.

**Daneben hinzufügen** und **Board ersetzen** sind für die Elemente auf dem Board je ein Schritt Rückgängig; eine ersetzte
Agenda bringt Rückgängig nicht zurück. Während einer offenen Abstimmung wird beides abgelehnt.

Ein Board aus einer Workshop-Vorlage hat ihre Agenda, jeder Punkt ist mit seinem Rahmen verknüpft. Eine Vorlage, die neben
dem Inhalt oder auf ein geöffnetes leeres Board gesetzt wird, bringt keine Agenda mit.

**Board als Vorlage speichern…** und **Auswahl als Vorlage speichern…**
behalten deine eigenen für später; sie erscheinen in diesem Menü und im Formular **Neues Board**. Betrachter sehen es nicht.

## Exportieren und importieren

![Das Menü zum Exportieren](images/13-export.png)

**Exportieren** (im Menü **Board**) speichert das Board als **PNG**- oder **SVG**-Bild, **PDF**-Dokument oder **Excalidraw-Datei** (`.excalidraw`).
Mit **Nur die Auswahl** (wenn etwas ausgewählt ist) wird nur dieser Teil exportiert.

Die **Optionen** unter den Formaten merkt sich dein Browser: bei einem **PDF**, ob ein Board mit Rahmen **eine Seite pro Rahmen** ergibt (in der
Reihenfolge der Namen der Rahmen, wenn diese nummeriert sind, wie die Seiten eines importierten PDF, sonst von links oben nach rechts unten; jede
Seite hat den Namen des Rahmens als Überschrift und als Lesezeichen) oder das ganze Board auf einer Seite liegt, die **Seitengröße** (Größe des
Inhalts, A4 oder Letter) und die **Ausrichtung**; für alle Formate die **Farben** (wie auf dem Bildschirm, hell oder dunkel), den **Hintergrund**
(aus lässt ihn durchsichtig) und bei **PNG** den **Maßstab** (1×, 2× oder 3×). Mit **Nur die Auswahl** und ausgewählten Rahmen werden nur diese zu
Seiten. Bilder auf dem Board gehören zur Datei.

**Importieren** (im Menü **Board**) nimmt in das geöffnete Board eine `.excalidraw`-Datei (sie ersetzt, was auf dem Board ist, und fragt vorher
nach), ein PDF (siehe unten) oder eine CSV-Datei mit Haftnotizen (siehe unten).

### Einen Raum als ein PDF exportieren

Auf der Seite eines Raums macht **Raum exportieren** aus allen Boards, die du im Raum lesen darfst, ein PDF: für jedes Board eine Titelseite mit
seinem Namen (und einem Hinweis, wenn es leer ist oder nicht geladen werden konnte), dann seine Seiten, wie das Exportmenü sie machen würde (eine pro
Rahmen, mit deinen gemerkten Optionen). Jedes Board wird dafür der Reihe nach im Hintergrund geöffnet, das dauert ein paar Sekunden pro Board; der
Fortschritt wird gezeigt und lässt sich abbrechen. Bei einem Raum mit mehr als 20 Boards fragt Elysion vorher und sagt, wie lange es dauern kann.

### Ein PDF aufs Board holen

Wähle mit **Importieren** eine `.pdf`-Datei oder ziehe eine auf das Board. Ein Fenster zeigt die Seiten als kleine Bilder: Wähle ab, was du nicht
brauchst (anfangs sind alle gewählt, von einem längeren PDF lassen sich die ersten 50 importieren), lege fest, wie scharf sie sein sollen (1.600
Pixel Breite sind gut für den Bildschirm) und klicke **Importieren**. Jede Seite wird zu einem Bild in einem Rahmen namens **Seite 1**, **Seite 2**
und so weiter; die Rahmen liegen als Raster in der Mitte dessen, was du siehst, die anderen sehen sie einen Moment später, und **Rückgängig** nimmt
alle in einem Schritt wieder weg. Das PDF wird in deinem Browser gelesen und nie an einen Server geschickt; gespeichert werden nur die Bilder der
Seiten. Ein PDF, das mit einem Passwort geschützt, größer als 10 MB oder kein PDF ist, wird mit einer Meldung abgelehnt; der Fortschritt eines langen
PDF wird Seite für Seite gezeigt und lässt sich abbrechen.

### Haftnotizen aus einer CSV-Datei importieren

Der CSV-Import holt Haftnotizen herüber. Wähle mit **Importieren** eine `.csv`-Datei: den Export der Haftnotizen aus Miro oder Mural oder eine
einfache Datei mit einer Spalte Text (eine Notiz pro Zeile). Jede Zeile wird zu einer Haftnotiz in einem Raster in der Mitte dessen, was du siehst,
gefärbt wie die Farbspalte der Datei (die nächste der acht Notizfarben; Gelb, wenn es keine gibt), und **Rückgängig** nimmt alle in einem Schritt
wieder weg. Nichts auf dem Board wird ersetzt, deshalb wird vorher nicht gefragt. Eine Datei hat höchstens 500 Notizen; eine Datei, deren Kopfzeile
keiner der Exporte ist, oder eine ohne Notizen wird mit einer Meldung abgelehnt. Die Datei wird in deinem Browser gelesen.

## Versionen und der Verlauf

Elysion bewahrt frühere Stände eines Boards auf, damit du zurückgehen kannst. Öffne das Fenster **Verlauf** über das Menü **Board** oder mit **Alt+H**. Es listet die Versionen nach Tagen gruppiert, neueste zuerst, jede mit einem Vorschaubild
(ohne Bilder), Name oder Art, Uhrzeit, Urheber, Zahl der Elemente und Größe.

- **Version speichern** (Eigentümer und Bearbeiter) behält das Board, wie es jetzt ist, auf Wunsch mit einem Namen bis 120 Zeichen.
- Elysion speichert außerdem **automatische Versionen**, während sich das Board ändert, höchstens etwa eine pro Stunde, und bei jeder
  Wiederherstellung eine Version **Vor der Wiederherstellung**.
- Ein Board behält bis zu 100 gespeicherte Versionen. Von den automatischen und den Versionen „Vor der Wiederherstellung“ behält es die neuesten
  50 und keine, die älter als 30 Tage ist.
- **Umbenennen** (Eigentümer und Bearbeiter, nur gespeicherte Versionen) und **Löschen** (Eigentümer) stehen an jedem Eintrag.
- **Wiederherstellen** (Eigentümer) setzt das Board für alle auf eine Version zurück; der Stand davor bleibt als **Vor der Wiederherstellung**
  erhalten, und die anderen erfahren, wer was wiederhergestellt hat.
- **Als neues Board öffnen** (alle, auch Betrachter) macht aus einer Version ein neues eigenes Board mit ihren Bildern und lässt dieses, wie es ist.

Betrachter können das Fenster öffnen und ansehen; speichern, umbenennen, löschen und wiederherstellen können sie nicht.

## Einen Workshop leiten

Agenda, Timer und Abstimmung sind für die, die eine Sitzung leiten. Alle auf dem Board sehen sie; Eigentümer und Bearbeiter starten und beenden sie, und alle, auch Betrachter, stimmen ab.

### Die Agenda

Die **Agenda** plant einen Workshop Schritt für Schritt und führt ihn. Öffne sie mit dem Knopf **Agenda** in der Kopfleiste oder mit **Alt+A**; sie liegt rechts, wo auch Kommentare und Verlauf sind.

1. **Füge** die Schritte **hinzu**: Titel (bis zu 200 Zeichen) und geplante Minuten. Benenne einen Schritt um oder ändere seine Minuten direkt;
   ordne neu durch Ziehen, mit den Pfeilknöpfen oder mit **Alt+Pfeil nach oben** und **Alt+Pfeil nach unten** auf ihm; das **×** löscht ihn. Die
   unterste Zeile zeigt die Summe und das geplante Ende.
2. Wähle einen **Rahmen** auf dem Board und drücke **Mit Rahmen verknüpfen** an einem Schritt: Der Schritt nennt seinen Rahmen
   (das kleine **×** löst ihn).
3. **Starten** an einem Schritt macht ihn für alle zum aktuellen (er ist hervorgehoben, und ein Screenreader sagt ihn an), startet den **Timer** mit
   seinen Minuten und bringt alle einmal zu seinem Rahmen, wie **Alle zu mir holen**: Niemand folgt dir danach.
4. **Weiter** schließt den aktuellen Schritt ab und startet den nächsten. Ist die Zeit um, sagt die Agenda es, geht aber nicht von selbst weiter.
   Neben den geplanten Minuten zeigt jeder Schritt die tatsächlich gebrauchte Zeit.

Betrachter sehen die Agenda und den aktuellen Schritt und ändern nichts. Die Agenda gehört zum Board: Sie wird mit ihm gespeichert und kommt mit
einer daraus gespeicherten **Vorlage** mit (ein Board aus der Vorlage beginnt mit allen Schritten offen und ohne gebrauchte Zeit; eine Vorlage, die
man einem bestehenden Board hinzufügt, lässt dessen Agenda, wie sie ist). **Agenda als erste Seite eines PDF** im Exportmenü stellt die Schritte mit
geplanten und gebrauchten Zeiten vor ein PDF (standardmäßig aus).

### Der Timer

![Das Menü des Timers](images/07-timer-menu.png)

**Timer** öffnet ein Menü: Wähle 1, 2, 5, 10 oder 15 Minuten (oder tippe eine Zahl) und drücke **Starten**. Der Countdown steht in der Kopfleiste
**für alle auf dem Board**, und am Ende ertönt ein kurzer Signalton (**Den Signalton am Ende stummschalten**, wenn du ihn nicht möchtest).

![Ein laufender Timer](images/08-timer-running.png)

Während er läuft, hat die Kopfleiste **Pausieren** (und Fortsetzen), **+1** für eine Minute mehr, **Stoppen** (das rote Quadrat) und den Schalter
für den Signalton. Der Timer gehört zum Board: Wer später dazukommt oder neu lädt, sieht die restliche Zeit.

### Punkte-Abstimmung

![Eine Abstimmung starten](images/09-voting-start.png)

1. **Abstimmung** öffnet ein Formular: ein **Name**, die **Stimmen pro Person** (3, 5, 10 oder eine eigene Zahl) und, wenn du willst, **Zeigen, wer
   wofür gestimmt hat** (aus: Das Ergebnis zeigt nur Zahlen). Drücke **Starten**.

   **Um nur über bestimmte Elemente abzustimmen**, wähle sie auf dem Board aus, bevor du das Formular öffnest oder während es offen ist: Das
   Formular zeigt, worüber abgestimmt wird, „3 ausgewählte Elemente“ oder „Alles auf dem Board“. Mehrere wählst du mit gedrückter
   Umschalttaste aus, oder indem du einen Rahmen um sie ziehst. Linien, Pfeile und Zeichnungen bekommen keine Stimmen und zählen nicht mit.
   Ist nichts ausgewählt, kann über alles abgestimmt werden. Eine Abstimmung kann sich auf höchstens 500 Elemente beziehen.

2. Während die Abstimmung läuft, **klicke ein Element an** (eine Haftnotiz, eine Form), um ihm eine Stimme zu geben. Kleine Punkte an seiner Ecke
   sind deine eigenen Stimmen; ein Klick auf einen Punkt nimmt die Stimme zurück. Der Knopf in der Kopfleiste und ein Hinweis über der
   Werkzeugleiste sagen, wie viele Stimmen du noch hast. Geht es um ausgewählte Elemente, sehen alle diese bis zum Ende in einem **fetten
   Rahmen**, und nur sie bekommen Stimmen.

   Während die Abstimmung läuft, **kann niemand das Board ändern**, auch nicht, wer sie gestartet hat: Die Zeichenwerkzeuge sind gesperrt, und
   ein Import oder eine Vorlage wird abgelehnt. Verschieben der Ansicht, Zoomen, Kommentare, Timer und Agenda gehen wie immer. Ein Text, den du
   beim Start gerade schreibst, bleibt erhalten. Endet die Abstimmung, können alle, die bearbeiten dürfen, wieder bearbeiten.

   ![Eine laufende Abstimmung](images/10-voting-open.png)

3. Die Abstimmung endet, wenn die Moderation **Abstimmung beenden** drückt, **oder von selbst, wenn alle, die auf dem Board sind und abstimmen
   dürfen, ihre Stimmen aufgebraucht haben**.
4. Die **Ergebnisse** öffnen sich für alle in einem kleinen Fenster rechts: die Elemente mit Stimmen, das meistgewählte zuerst, mit der Zahl der
   Stimmen. Ein Klick auf ein Ergebnis springt zum Element. Das Fenster lässt sich an seinem Titel verschieben und verdeckt das Board nicht.

   ![Die Ergebnisse](images/11-voting-results.png)

   Eigentümer und Bearbeiter können **Ergebnisse löschen** (ein zweiter Druck bestätigt) oder eine **Neue Abstimmung…** starten. Wer später
   dazukommt, öffnet die Ergebnisse mit dem Knopf **Ergebnisse**.

Während eine Abstimmung läuft, siehst du nur **deine eigenen** Stimmen, nie die der anderen, und der Server enthält sie dir vor. Das Ergebnis zeigt
Zahlen, und Namen nur, wenn die Abstimmung mit Namen gestartet wurde. **Betrachter stimmen mit**; nur Eigentümer und Bearbeiter starten, beenden
und löschen eine Abstimmung.

## Kommentare

Der Knopf **Kommentare** in der Werkzeugleiste (oder die Taste **C**, wenn nicht zwei Elemente zum Verbinden ausgewählt sind) öffnet die Kommentare rechts.
Der Knopf zeigt, wie viele Threads offen (noch nicht erledigt) sind, ohne dass du die Kommentare öffnen musst; die Zahl ändert sich, wenn jemand auf dem Board einen Thread beginnt, erledigt oder wieder öffnet.

1. Klicke ein **Element** oder eine leere Stelle des Boards: Der Kommentar hängt daran. Ein Kommentar an einem Element wandert mit; ein Kommentar an einer Stelle bleibt dort.
2. Schreibe den Kommentar (bis zu 2.000 Zeichen) und drücke **Kommentieren**; Strg+Enter sendet ebenfalls. Mit **@** erwähnst du jemanden: Die Liste bietet die Mitglieder des Boards an
   (Eigentümer sehen zuerst alle, alle bekommen die, die schon kommentiert haben; ab zwei Buchstaben findet die Liste auch jeden, der sich bei Elysion angemeldet hat, nach Name oder E-Mail). Eine Erwähnung erscheint als Name. Benachrichtigt wird noch niemand.
3. Eine kleine Markierung mit der Zahl der Nachrichten sitzt am Element. Ein Klick öffnet den Thread, dort kannst du **antworten** und ihn **erledigen**
   (**Wieder öffnen** holt ihn zurück). Offene Threads stehen zuerst, erledigte danach.
4. **Löschen** entfernt eine eigene Nachricht; der Eigentümer des Boards kann jede löschen. Mit der letzten Nachricht verschwindet der Thread.

**Threads, die dich erwähnen,** tragen in der Liste die Markierung **@**. Gibt es einen, erscheint über den Threads der Knopf **Erwähnt mich** mit der Zahl der offenen Threads, die dich erwähnen. Ein Klick zeigt nur die Threads, die dich erwähnen, offene und erledigte; ein weiterer zeigt wieder alle. Der Filter ist bei jedem Öffnen der Kommentare aus und schaltet sich selbst ab, wenn du über seine Markierung einen Thread öffnest, den er verbergen würde.

**Betrachter können kommentieren** (das Einzige, was sie auf einem Board tun können). Die Kommentare gehören zum Board und werden mit ihm gespeichert; in PNG, SVG und `.excalidraw` erscheinen sie nicht, und **Strg+Z** macht sie nicht rückgängig.
Für ein PDF wählst du im Exportmenü **Kommentare in einem PDF**: Sie kommen als Textseiten ans Ende, die offenen zuerst. Die Option ist standardmäßig aus.
Wer eine Nachricht geschrieben hat, ist eine Regel der Oberfläche: Sie verhindert, dass man fremde Nachrichten löscht, wer aber an die Daten des Boards kommt, könnte auch als jemand anderes schreiben.

## Zugriffstokens und Webhooks

Um Elysion aus einem Skript zu benutzen, öffne im Menü unter deinem Namen **Zugriffstokens**: Gib dem Token einen Namen und die Bereiche, die es
braucht, wähle, wie lange es gilt (7, 30 oder 90 Tage oder ein Jahr), und kopiere es, wenn es erstellt ist, denn es wird nur einmal gezeigt.
**Widerrufen** beendet es. Eine Person hat höchstens 50 aktive Tokens. Was ein Token kann, steht in der [öffentlichen API](./api.md) (englisch).

Um zu erfahren, wenn auf einem Board etwas passiert, fügt sein Eigentümer auf dem Reiter **Webhooks** des Fensters **Teilen** einen **Webhook** hinzu
(ein Board hat höchstens 10). Siehe [webhooks](./webhooks.md) (englisch).

## Tipps

- **An Inhalt anpassen** (der letzte Zoom-Knopf), wenn du dich verlaufen hast; die Übersicht unten links zeigt, wo du bist.
- **Dupliziere** ein Board über seine Karte, um die nächste Sitzung mit demselben Aufbau zu beginnen.
- Nimm einen **Raum** pro Team, lege die Boards des Teams hinein und füge die Personen einmal zum Raum hinzu.
- Überlasse **Timer** und **Abstimmung** der Sitzungsleitung; gib allen anderen die Rolle **Bearbeiter** und denen, die nur folgen, **Betrachter**.
