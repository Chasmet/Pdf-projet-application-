# PDF Pro

Application web installable de Sync 30 : création de dossiers PDF, fusion, conversion d’images et édition d’un PDF existant.

## Modifier un PDF

1. Choisis **Ouvrir un PDF**. L’éditeur utilise tout l’écran.
2. Pince, touche deux fois ou utilise **− / +** pour zoomer de 25 à 600 %. Glisse sur le fond pour déplacer la page. Touche le pourcentage pour revenir à la largeur initiale ou le cadre à droite pour voir la page entière.
3. Choisis **Signer** et trace au doigt ou au stylet. La flèche annule un trait. **Effacer** permet de recommencer. Tu peux tourner le téléphone pour agrandir la zone de dessin.
4. Appuie sur **Placer sur la page**. La signature apparaît au centre de la zone visible. Glisse le cadre bleu à l’endroit voulu. La poignée et les boutons **− / +** du bas règlent sa taille. Valide avec **OK**. Pour la réutiliser sur une autre page, touche à nouveau **Signer**.
5. Les outils **Texte**, **Date** et **Coche** ajoutent aussi des éléments déplaçables. Touche un ajout pour le corriger ou le supprimer. Les deux flèches du haut annulent ou rétablissent les modifications.
6. Sélectionne **Exporter** pour télécharger une copie. L’original reste intact.

La signature dessinée est visuelle, pas certifiée. Les pages existantes restent en PDF ; ce module ne convertit pas tout le document en images. Les PDF chiffrés, certains formulaires XFA et les PDF déjà signés numériquement ne sont pas modifiés. Les ajouts en cours sont conservés en mémoire jusqu’au téléchargement, pas sur un serveur. Le chargement initial des bibliothèques de lecture et d’écriture peut demander une connexion.

## Mises à jour

L’édition est hébergée sur GitHub Pages et n’installe pas d’APK. Le menu **Réglages · Mise à jour** propose une vérification automatique ou manuelle. Une version en attente peut être appliquée après l’export du document, sans rechargement imposé en cours d’édition.

Pour toute évolution de la page ou de ses fichiers locaux, incrémenter `VERSION` dans `pdf-pro-sw.js` dans le même commit. Le service worker met en cache uniquement la liste d’éléments de l’application, pas les documents.


## Vérifications

- `node tests/test-sw.cjs` contrôle la gestion du cache.
- `python tests/test-pwa-update.py` contrôle le changement de version et la protection du brouillon.
- `python tests/test-editor.py` simule les gestes tactiles, contrôle le placement sur quatre orientations et relit le PDF exporté. Il utilise Playwright, Chromium et PyMuPDF. Pour exécuter les tests avec un autre binaire, définir `CHROMIUM_BIN`. Pour utiliser des copies locales des dépendances de l’éditeur, définir `PDF_TEST_DEPS` avec le dossier contenant `pdf-lib.min.js`, `pdf.min.mjs` et `pdf.worker.min.mjs` des versions indiquées dans le projet.
