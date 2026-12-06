# Dominion PROD 2.22.3 – Release-Vorbereitung

Stand: 06.12.2026, Quellcode-Referenz 33925189650cc0ed38f23380817f15b29657ae57.

## Verifiziert
- Android regression: 113/113, keine Fehler oder übersprungenen Tests (Run 47685357551).
- PROD regression: erfolgreich (Run 47685357567).
- Paket app.dominion.mobile, Version 2.22.3, Code 22203.
- Produktiver Update-Kanal updates/production/, Manifest zunächst deaktiviert.

## Vor Veröffentlichung
1. Aktuellen PROD-Datenbestand und Firebase-Regeln sichern; keine Datenmigration.
2. Android-App app.dominion.mobile im bestehenden Firebase-Projekt dominionapp-45bfa registrieren; google-services.json lokal ablegen.
3. Separaten PROD-Signaturschlüssel sicher erstellen und sichern; SHA-256-Zertifikat registrieren.
4. App Check / Play Integrity für die außerhalb des Play Store verteilte App konfigurieren und praktisch prüfen. Bestehende TEST-/Web-Konfiguration nicht verändern.
5. Aktive Storage-Regeln prüfen; nur autorisierte Rollen dürfen PROD-Updates lesen, keine Client-Schreibrechte; bestehende TEST-Regeln erhalten.
6. Lokalen Build und signierte Release-APK prüfen (Paket, Version, Zertifikat, SHA-256).
7. Produktive Functions gezielt veröffentlichen; keine TEST-Functions löschen oder ändern.
8. APK und Manifest erst nach Zugriffsprüfung veröffentlichen; erste Installation und praktische Regressionstests.

## Grenzen
Automatisierte Tests sind keine Android-Build-, Firebase-Live- oder Geräteprüfung. Kein Deployment und keine Änderung am Produktivdatenbestand durch diese Release-Vorbereitung.
