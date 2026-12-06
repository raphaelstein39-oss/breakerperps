# Breaker · Design-Handoff für Claude Code

Stand 3. Dezember 2026. **Moss Light ist die gewählte Richtung.** Dieses Briefing ersetzt die gestalterischen Vorgaben aus dem früheren Claude-Startprompt. Es umfasst Desktop und Mobil für Stresstest, Regel und Aktivität.

## Auftrag zum Einfügen in Claude Code

> Lies diese Datei vollständig und sieh dir die verlinkte Desktop- und Handyvorschau an. Prüfe dann im bestehenden Projekt die Routen, UI-Komponenten, Datenadapter, Wallet-Anbindung und Tests. Setze Moss Light sowie den beschriebenen Desktop- und Mobilablauf in diesem Projekt um. Beginne beim lesenden Stresstest und dem Vergleich, danach folgen Regelfreigabe und Aktivität. Die Abschnitte „Zielzustand“ und „Abnahme“ sind für das Ergebnis maßgeblich. Die Vorschau liefert die visuelle Referenz und das Beispielmodell. Nutze für echte Zustände und Transaktionen die verifizierten Anbindungen des Projekts. Wenn die Ausführung noch offen ist, verwende den lesenden Shadow-Modus. Prüfe Desktop bei 1260 px, Mobil bei 390 und 320 px und den Ablauf mit Tastatur. Liefere die funktionierende Änderung mit einem kurzen Hinweis auf verifizierte und offene Integrationspunkte.

## Referenzen

| Referenz | Wofür sie dient |
|---|---|
| [Interaktiver Desktop-Stresstest](https://breaker-moss-risk-preview.raphaelstein39.chatgpt.site/) | Kontowahl, Typografie, Diagramm, Navigation und Regler |
| [Vergleich mit und ohne Breaker](https://breaker-moss-risk-preview.raphaelstein39.chatgpt.site/#compare) | Derselbe Kursrückgang, zwei Pfade, drei Zeitpunkte |
| [Interaktive Mobilvorschau](https://breaker-moss-risk-preview.raphaelstein39.chatgpt.site/mobile.html) | 390 px auf Desktop, Vollbild am Handy. Die untere Navigation öffnet alle drei Screens. |
| [Regelvorschau](https://breaker-moss-risk-preview.raphaelstein39.chatgpt.site/#rule) und [simulierter Ausführungsbeleg](https://breaker-moss-risk-preview.raphaelstein39.chatgpt.site/#receipt) | Form, Freigabe und Aktivitätsansicht |
| [B-Zeichen mit Negativraum](https://chatgpt.com/library?file_id=libfile_c279a8caf7bc819194dc9e00273ec99a&account_id=personal) | Geometrisches B mit sichtbarem Einschnitt. Kleine einfarbige Version wie in der Navigation der Vorschau. |

Die Vorschauen gehören zum privaten Entwurf. Die Vorgaben und Testwerte unten reichen auch ohne Zugriff auf die Links zur Umsetzung.

## Produkt und Sprache

Breaker zeigt, wie die Verluste mehrerer Positionen den gemeinsamen Sicherheitenpuffer eines Cross-Margin-Kontos verändern. Wer eine Regel scharf schaltet, legt vorab fest, unter welcher Schwelle Breaker welche Position einmalig reduzieren darf. Zielgruppe für den Einstieg sind Trader, die einen Stop-Loss kennen und den Zusammenhang mit Cross-Margin noch nicht intuitiv verstehen.

Die Oberfläche bleibt auf Englisch. Jeder Ergebniszustand soll in Worten verständlich sein. Zahlen, Formeln und Transaktionsdaten geben ihm Genauigkeit. Verwende kurze Sätze wie **“Neither position reaches its stop.”** und **“Higher is safer. Liquidation threshold 1.00×.”**. Verwende im Regelformular die tatsächlichen Größen und Preise des ausgewählten Kontos. Kennzeichne im Beispiel alle Daten und Aktionen als Simulation.

## Designsystem

| Rolle | Richtwert |
|---|---|
| Arbeitsfläche | `#F0F2E9` |
| Flächen für Form und Tabelle | `#F9FAF5` |
| Navigation | `#EDF0E6` |
| Primärtext | `#17231B` |
| Sekundärtext | `#4B5C4C` |
| Trennlinien | `#C7CFC0` |
| Primäraktion | `#223225` mit Text `#F0F3E7` |
| Dunkle Ergebnisfläche | `#17291E` → `#2C4433` → `#415D44` |
| Plot und Werte mit Breaker | `#DDF3AE`, durchgezogene Linie |
| Vorgeschlagene Schwelle / Vorwarnung | `#EFCFAF` auf dunkler Fläche |
| Liquidationsschwelle und Verlauf ohne Reduktion | `#FFB6A1` für kritische Kennzeichnung, `#F3B29B` gestrichelt im Vergleich |
| Kritische Meldung auf heller Fläche | `#863D25` auf `#F7E8D8` |

- **Inter** für UI, Überschriften und Zahlen. Große Kennzahlen mit tabellarischen Ziffern. **JetBrains Mono** nur für technische Metadaten wie Signaturen und Zeitstempel.
- Arbeitsbreite auf Desktop bis rund 1180 px. Eine dominierende dunkle Ergebnisfläche pro Ansicht. Formbereiche und Datensätze mit ruhigen Trennlinien, wenig Schatten, Kartenradius etwa 12–16 px.
- Die diagonale Gravur ist das Markendetail von Moss Light. Beschränke sie auf den äußeren Rand der dunklen Fläche. Zahlen, Kurven und Schwellenbeschriftungen bekommen einen ruhigen Hintergrund.
- Das kompakte B und das Wortzeichen sitzen links in der Navigation. Rechts steht der Datenmodus, etwa **“Offline demo”**. Keine Variantenumschaltung im Produkt.
- Verwende Farbe zusammen mit Statuswort, Linienstil oder Icon. Priorität haben Kontrast, Tastaturfokus und schnelle Lesbarkeit. Vermeide Neon, Glasflächen, Verläufe auf Buttons, übergroße Pillen für jeden Zustand und eine zusätzliche Marketingseite vor dem Werkzeug.

## Screen 1 · Account stress test

1. **Einstieg.** Zeige sofort ein befülltes, als **“Example account”** gekennzeichnetes Beispiel. Unter **“Account stress test”** steht **“Your positions share one pool of collateral. Together, their losses can put your account at risk before either stop is reached.”**
2. **Kontozugang.** Stelle **“Check my account”** sichtbar neben die Kontowahl. Zusatz **“Read-only · No wallet connection”**. Beschrifte das Adressfeld mit dem Adresstyp, den der echte Adapter auflöst. Für die Offline-Vorschau nenne die fehlende Live-Abfrage verständlich. Bei echten Daten zeige ausgewähltes Konto, Datenstand, Ladefehler, veraltete Daten und leeres Konto jeweils eindeutig. Eine alte Momentaufnahme darf keine Signierbereitschaft vortäuschen.
3. **Ergebnis.** Zeige **“Starting buffer 3.11×”** und **“In this scenario 1.69×”** nebeneinander, mit **“Neither position reaches its stop”** und einer klaren Referenz auf **1.00×**. Bei **1.69×** steht der Puffer unter dem vorgeschlagenen Trigger und noch über der Liquidationsschwelle. Die Regelbeschriftung folgt der tatsächlichen Phase, etwa **“Proposed trigger · 2.20×”** oder **“Armed trigger · 2.20×”**. Nach Ausführung bzw. Widerruf kennzeichne sie als aufgezeichneten Trigger oder entferne sie aus der aktuellen Risikografik.
4. **Bedienung.** Grafik, Regler und Ergebnis gehören zusammen. Biete **“Both markets fall”**, **“SOL only”** und **“NVDA only”**. Nenne die Bewegungen beider Märkte direkt am Regler. Die X-Achse zeigt die Kursänderung des gewählten Referenzmarktes und beginnt bei **0 %**. Im gemeinsamen Modell folgt NVDA dem SOL-Rückgang im Verhältnis 5 zu 7. Die Y-Achse zeigt den Kontopuffer. Den Pfad an der Liquidationsschwelle beenden. Verbindung und Farben für Szenario, Trigger und Schwelle eindeutig beschriften.
5. **Stops.** Pro Markt eigener Stop-Kurs, Szenario-Kurs und Status **“Stop not reached”**, **“Stop level reached”** oder bei entsprechenden echten Daten **“No stop set”**. Das erreichte Kurslevel und einen bestätigten Fill getrennt darstellen. Im Beispiel gibt es keine Simulation eines Stop-Fills. Im Produkt ändert ein tatsächlicher Fill die Positionen und damit die Rechnung.
6. **Aktion.** **“Compare with and without Breaker”** öffnet den geführten Vergleich. **“Preview a one-time reduction”** führt ohne Wallet-Aktion zur Regelvorschau. Margin-Aufschlüsselung und Modellannahmen sind aufklappbar.

### Geführter Vergleich

Beide Verläufe starten im gleichen Konto und verwenden denselben Kurspfad. Der Unterschied entsteht beim einmaligen Reduzieren von **200 der 400 SOL**. Die **350 NVDA** bleiben offen. Beim Ergebnis öffnet der Vergleich direkt, die drei Schritte sind jederzeit wählbar.

| Schritt | SOL | NVDA | Ohne Breaker | Mit Breaker |
|---|---:|---:|---:|---:|
| Start | 0 % | 0 % | 3.11× | 3.11× |
| Teilverkauf | −2.8 % | −2.0 % | 2.18× | 2.54× nach Teilverkauf |
| Ergebnis | −6.4 % | −4.6 % | 0.91× rechnerisch | 1.39× |

- Beide Stops bleiben in diesem Verlauf unerreicht. **SOL-Stop −8.0 % bei etwa $66.30, NVDA-Stop −5.0 % bei etwa $143.30.** Der gesonderte Button **“Test NVDA at its stop”** stellt NVDA auf −5.0 % und SOL auf 0 % und zeigt genau einen erreichten Stop.
- Vor der Auslösung verlaufen beide Linien gemeinsam. Am Verkauf steht **“Sold 200 of 400 SOL”**. Der gestrichelte Pfad ohne Breaker endet bei **1.00×**. **0.91×** ist die modellierte Fortschreibung unveränderter Positionen am gewählten Endpunkt. Weise das am Ergebnis aus. Der Fall mit Breaker endet oberhalb der Schwelle, während die verbleibenden Positionen weiterhin Kursrisiko haben. Die reduzierte SOL-Position partizipiert bei einer Erholung entsprechend weniger.
- Reproduzierbare Fixture für die UI. Startkurse SOL **$72.07**, NVDA **$150.84**. Effektive Sicherheiten **$5,899**. Feste Maintenance-Sätze SOL **2 %**, NVDA **2.5 %**. Puffer = effektive Sicherheiten geteilt durch Maintenance Margin. Beim Paarszenario prüft das Modell den Trigger **unter 2.20×** in SOL-Schritten von 0.1 Prozentpunkten. Angenommener einmaliger Fill von 200 SOL zu **99.8 %** des Marks beim Trigger plus **0.035 %** Gebühr auf den Fillwert, rund **$69.91** je SOL und **$4.89** Gebühr. Rechne den weiteren Kurspfad mit 200 verbleibenden SOL. Die Fixture ist an das Vergleichsbeispiel gebunden, auch wenn der Nutzer das Regelformular separat verändert.

## Screen 2 · Rule

Auf Desktop stehen sechs Eingabefelder links, die Konsequenz und Freigabe rechts. Auf Mobil läuft der Ablauf einspaltig von den Feldern zur Zusammenfassung und dann zur Freigabe.

| Feld | Beispielwert |
|---|---|
| Trigger | Puffer unter **2.20× Maintenance Margin** |
| Position | **SOL long** im ausgewählten Konto |
| Höchstmenge | **200 SOL** |
| Mindestfill | **160 SOL** |
| Preisgrenze | **1.5 %** Abstand vom Mark bei Ausführung |
| Ablauf | **7 Tage**, in der Zusammenfassung zusätzlich konkretes Datum und Uhrzeit mit Zeitzone |

- **Konsequenz vor der Freigabe.** Beispiel **“If your buffer falls below 2.20×, Breaker can sell 160–200 of your 400 SOL once. A successful fill leaves 200–240 SOL.”** Wenn die signierte Höchstmenge die gesamte betrachtete Position abdeckt, zeige ausdrücklich **“This rule can close your entire SOL long.”** Erkläre, dass die Regel bei unzureichendem Fill oder fehlender Verbesserung des Puffers scharf bleibt, sofern die geprüfte Programmlogik genau das garantiert. Eine scharfe Regel kann die Liquidationsgefahr nicht in jedem Verlauf abwenden.
- **Preisgrenze in Handlungssprache.** Für Long-Reduktion im Beispiel **“Minimum sale price: 98.5% of the mark at execution.”** Bei unterstützten Shorts zeige die spiegelbildliche maximale Kaufpreisgrenze. Validierung für Mindestfill, Maximalmenge, Preisgrenze, Ablauf und passende Positionsrichtung. Weise den Fehler am betreffenden Feld aus.
- **Zwei sichtbare Berechtigungsabschnitte.** **“Permission granted on Phoenix”** zeigt den tatsächlich verifizierten technischen Umfang einschließlich gegebenenfalls betroffener Subkonten und erlaubter Aktionen. **“Limits enforced by Breaker”** nennt das signierte Konto, Position, Richtung, Menge, Mindestfill, Preisgrenze, eine erfolgreiche Auslösung und Ablauf. Zeige den tatsächlichen Status der Upgrade-Authority, sobald verifiziert. Berechtigungen und Programmbeschränkungen bleiben bis zur Freigabe sichtbar.
- **Review und Wallet.** Nach der Vorschau folgt die Bestätigung mit denselben wirksamen Werten. Die Wallet-Anfrage gehört erst an diese explizite Aktion. Offline heißt die Aktion **“Arm demo rule”** und zeigt eine lokale Bestätigung. Echte Ausführung nur anbinden, wenn der Projektpfad dafür verifiziert ist. Andernfalls **Shadow** als lesende Beobachtung mit eigener Beschriftung.

## Screen 3 · Activity

- **Regel und Berechtigung als getrennte Zustände.** Oben stehen etwa **“Rule · Executed once”** und **“Trading permission · Still active”**. Die Berechtigungszeile folgt dem verifizierten Zustand der Delegation. **“Revoke permission”** steht genau dort. Erst nach Bestätigung **“Revoked”** anzeigen. Bei einer scharfen Regel ist Activity der bevorzugte Einstieg für zurückkehrende Nutzer.
- **Beleg direkt darunter.** Menge, Durchschnittspreis und signierte Preisgrenze, verbleibende Position, **“Buffer immediately after execution”** mit Vorher-Nachher-Werten, Zeitpunkt, optional tatsächliche Gebühren sowie bestätigter Transaktionslink. Den historischen Nachher-Wert beim späteren Öffnen stets von einem gegebenenfalls aktuellen Puffer unterscheiden.
- **Verlauf.** Freigabe, abgelehnter Versuch, erfolgreiche Ausführung, Ablauf und Widerruf einzeln darstellen. Beim abgelehnten Beispielversuch zeige die verfügbare und die geforderte Menge sowie **“Rule stays armed”**, wenn der Zustand verifiziert ist. In Shadow gibt es Beobachtungsereignisse und keine Handelserlaubnis. Für Offline-Belege nur lokale Beispielereignisse anzeigen.

## Mobile Zielzustand

- **Einspaltig und mit dem Daumen bedienbar.** B und Datenmodus oben. **Stress test · Rule · Activity** als fest erreichbare untere Navigation mit Text und Icon. Safe Area und Platz unter dem letzten Inhalt gegen Überdeckung einrechnen. Mindestens 44 px hohe Haupt-Touchflächen, 16 px Eingabeschrift und kein horizontales Scrollen.
- **Vergleich.** Oben direkt das Ergebnis mit zwei gleichwertigen Spalten. Je Spalte steht die Konsequenz an der Zahl, etwa **“0.91× · Liquidation threshold crossed”** und **“1.39× · Above liquidation after the sale”**. **Start · Sale · Outcome** sind kurze Umschalter. Wähle die Überschrift nach Phase. Zu Beginn **“Two positions share one account”**, beim Verkauf **“Sold 200 of 400 SOL”**, beim Ergebnis **“The account reaches liquidation before either stop”** mit klar sichtbarem Szenariokontext.
- **Reihenfolge beim Ergebnis.** Kurzer Szenariokontext → Zahlenpaar mit Bedeutung → zwei kompakte Stop-Zeilen für SOL und NVDA → **“See how the buffer changes”** als aufklappbares Diagramm → Annahmen und weitere Aktionen. Beide Stop-Zeilen sollen auf 390 × 844 px ohne Scrollen zu sehen sein. Nutze dafür kurze Texte und kompakte Abstände, ohne die Schrift zu verkleinern. Auf kürzeren Screens darf der Bereich scrollen.
- **Stresstest.** Ausgangs- und Szenariowert bleiben nebeneinander. Regler direkt bei den Werten, damit die Änderung beim Ziehen sichtbar bleibt. Stop-Tabelle wird zur vertikalen Liste aus Name, Kursbewegung, Stop-Level und Status. Primäraktion in voller Breite.
- **Regel und Aktivität.** Labels über den Eingaben. Konsequenz, Berechtigung und Bestätigung in dieser Reihenfolge erreichbar. Nach einer Auslösung erst die beiden getrennten Statuszeilen samt Widerruf, dann Beleg und Verlauf. Eigene Zeiten, Mengen und Zustände früh sichtbar halten.

## Stand der aktuellen Vorschau und offene Änderungen

| Schon demonstriert | In der Umsetzung nachziehen |
|---|---|
| Moss Light, B-Zeichen, interaktiver Stresstest und vorbefülltes Beispiel | Sichtbares **“Check my account”** mit funktionierender Read-only-Anbindung, sobald diese im Projekt verifiziert ist |
| Vergleich mit drei Schritten, Teilverkauf-Markierung, zwei unabhängige Stops und Einzelfall NVDA | Mobil die Konsequenz an die Kennzahl setzen und beide Stop-Zeilen vor das Diagramm ziehen. **“Compare outcomes”** und **“Compare price paths”** durch die oben beschriebene Copy ersetzen. |
| Mobile 390-px-Vorschau mit Bottom-Navigation und aufklappbarem Chart | Alle drei Ansichten auf echten schmalen Viewports auf Lesbarkeit, Fokus und Überdeckung prüfen |
| Simulierte Regel, Fill, ablehnbarer Versuch und Widerruf | Geprüfte Wallet- und Onchain-Zustände oder klar ausgewiesener Shadow-Modus. Live-Freigabe und Live-Belege sind in der Offline-Vorschau nicht vorhanden. |

## Abnahme vor der Demo

1. Eine Person mit Stop-Loss-Grundwissen kann am Beispiel ohne Einführung sagen, warum die beiden Stops noch warten und der Kontopuffer trotzdem unter die Schwelle fällt.
2. **Start**, **Sale** und **Outcome** zeigen exakt die Fixture-Werte. Bei Sale werden 200 SOL einmalig reduziert. Der Vergleich benutzt denselben Kursendpunkt. Der gestrichelte Pfad endet bei 1.00×.
3. Beim isolierten NVDA-Test erreicht nur NVDA seinen Stop. UI-Text und Rechner behandeln **Stop-Level erreicht** getrennt von **Fill bestätigt**.
4. Jeder Wert, für den eine Freigabe eingeholt wird, erscheint identisch in Formular, Zusammenfassung und Bestätigung. Die Regel kann ohne Wallet geprüft werden. Der Benutzer sieht vor der Unterschrift, welcher Umfang tatsächlich erteilt wird.
5. Aktivität unterscheidet scharfe, ausgeführte, abgelaufene und widerrufene Regeln sowie ihre Berechtigung. Der Vorher-Nachher-Wert ist als historisch erkennbar.
6. Prüfe bei **320, 390 und 1260 px**, per Tastatur, mit aufgeklapptem Chart und mit längerem Status- oder Fehlertext. Schließe mit einem vollständigen Ablauf vom Beispiel über die Regel bis zur Aktivität ab.
