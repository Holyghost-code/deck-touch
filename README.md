<p align="center"><img src="build/icon.svg" width="128" alt="Deck Touch"></p>

# Deck Touch

Interface tactile plein écran pour piloter un PC Windows, façon Steam Deck : lanceur d'apps et de jeux, widgets, mixeur audio, monitoring matériel et macros.

## Lancer

Prérequis : Windows 10/11 et Node.js 18+ (https://nodejs.org).

```
npm install
npm start
```

Exe portable : `npm run dist` (résultat dans `dist/DeckTouch.exe`).

## Lanceur

- **Pages par thèmes** (Jeux, Social, Outils…) : balayage de droite à gauche, ou toucher le nom de la page. Créer, renommer, décaler ou supprimer une page en mode édition.
- **Placement libre** comme les icônes du bureau : bouton « ✏️ Éditer », puis glisser-déposer (souris ou tactile) sur la case de ton choix, y compris d'une page à l'autre en amenant la tuile au bord de l'écran. Tailles variables et couleurs.
- **Dossiers** : déposer une tuile sur une autre pour les regrouper.
- **Appui long** sur une tuile : menu rapide (nouvelle instance, modifier, déplacer, supprimer).
- **Apps ouvertes** : un point vert signale une app en cours ; un tap la ramène au premier plan au lieu de la relancer.
- **Détection automatique des apps** : jeux Steam (toutes bibliothèques), raccourcis du menu Démarrer et applications du Microsoft Store ; on coche ce qu'on veut ajouter.
- **Icônes officielles** : icône du programme, pochette des jeux Steam, favicon des sites.
- **Fond d'écran** : couleur, dégradé ou image, transparence des tuiles, couleur d'accent.
- **Profils** (Jeu, Travail, Soirée…) : fond, tuiles, accent et page affichée d'un coup.
- **Écran de veille** discret (horloge) après quelques minutes sans toucher l'écran.
- **Export / import** de la configuration (onglet ⚙️ Système).

## Widgets

- **Météo** (Open-Meteo, ville automatique ou choisie).
- **Musique** : lecteur du média en cours dans Windows.
- **Mini-monitoring** : CPU, GPU (charge + températures) et RAM en tuile.
- **Horloge** et **Calendrier** (mois en cours).
- **Volume PC** (curseur + muet, micro en taille haute) et **Wave Link** (faders des canaux) directement sur une page.
- **Spotify** : API officielle (PKCE, sans secret). Pochette, couleurs dynamiques, paroles synchronisées (LRCLIB), file d'attente, playlists, ❤, choix de l'appareil. Nécessite un compte Premium et une app créée sur https://developer.spotify.com avec l'URI de redirection `http://127.0.0.1:8888/callback` ; le Client ID se saisit dans l'app (« Configurer »).

## Autres onglets

- **Système** : volume, luminosité (écrans intégrés), verrouiller, veille, redémarrer, éteindre, choix de l'écran d'affichage.
- **Mixeur** : Elgato Wave Link (Wave XLR) via son API locale, avec choix de la sortie.
- **Monitoring** : CPU, GPU, RAM, disques, températures et capteurs (LibreHardwareMonitor).
- **Macros** : enchaînement d'étapes (commande, raccourci clavier comme `ctrl+shift+esc`, app/lien, pause), organisées en pages avec placement libre comme le Lanceur.

## Manette

Croix / stick pour se déplacer, A pour valider, LB / RB pour changer d'onglet.

## Données et journal

Configuration : `%APPDATA%\DeckPC\config.json` (le nom du dossier est conservé depuis les premières versions). Le jeton Spotify est chiffré (Windows) dans le même dossier. Journal : `deckpc.log` (à côté de `main.js`, ou dans `%APPDATA%\DeckPC` pour l'exe).

## Prérequis / limites

- Température CPU : installer **PawnIO** (https://pawnio.eu) ; sinon « n/d ». Le watercooling Corsair n'est pas lu (rester sur iCUE).
- Les capteurs peuvent demander de lancer Deck Touch en administrateur.
- Luminosité : portables / écrans intégrés seulement.
- Pas de clavier virtuel intégré : utiliser le clavier tactile de Windows.

## Téléchargement

Récupère `DeckTouch.exe` dans l'onglet [Releases](../../releases/latest). C'est une version portable : tu le lances directement, sans installation.

> **Avertissement Windows** : l'exe n'est pas signé, donc SmartScreen peut afficher « Windows a protégé votre ordinateur » au premier lancement. Clique sur **Informations complémentaires**, puis sur **Exécuter quand même**. Le code source est entièrement visible dans ce dépôt._

## Licence

[MIT](LICENSE). Les composants tiers gardent leur propre licence (voir Crédits).

## Crédits

[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (MPL-2.0, DLL dans `lhm/`), [Open-Meteo](https://open-meteo.com), [LRCLIB](https://lrclib.net), Electron.
