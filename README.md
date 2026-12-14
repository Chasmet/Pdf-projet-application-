# PDF Pro

Application web installable de Sync 30 : création de dossiers PDF, fusion, conversion d’images et édition d’un PDF existant.

## Modifier un PDF

1. Dans **Modifier ou signer un PDF**, choisis un fichier.
2. Choisis Texte, Date, Coche ou Signature. Pour la signature, dessine-la toi-même, puis touche la page pour la placer.
3. Vérifie le placement et sélectionne **Télécharger la copie PDF**. L’original n’est pas écrasé.

La signature dessinée est visuelle, pas certifiée. Les pages existantes restent en PDF ; ce module ne convertit pas tout le document en images. Les PDF chiffrés, certains formulaires XFA et les PDF déjà signés numériquement ne sont pas modifiés. Les ajouts en cours sont conservés en mémoire jusqu’au téléchargement, pas sur un serveur. Le chargement initial des bibliothèques de lecture et d’écriture peut demander une connexion.

## Mises à jour

L’édition est hébergée sur GitHub Pages et n’installe pas d’APK. Le menu **Réglages · Mise à jour** propose une vérification automatique ou manuelle. Une version en attente peut être appliquée après l’export du document, sans rechargement imposé en cours d’édition.

Pour toute évolution de la page ou de ses fichiers locaux, incrémenter `VERSION` dans `pdf-pro-sw.js` dans le même commit. Le service worker met en cache uniquement la liste d’éléments de l’application, pas les documents.
