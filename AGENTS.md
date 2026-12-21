# AGENTS.md — Plateforme multijeux

## 1. Mission

Maintenir et améliorer la plateforme de jeux multijoueurs en respectant sa direction artistique, son architecture existante et son ergonomie. Toute modification doit préserver la cohérence entre les jeux et privilégier une expérience de jeu immédiate, lisible et fluide.

## 2. Avant de modifier le projet

- Examiner les fichiers concernés, les composants partagés, les styles, les tokens graphiques et les conventions existantes.
- Identifier la logique de jeu côté client et côté serveur ainsi que les événements réseau, s'ils existent.
- Réutiliser les composants et utilitaires existants avant d'en créer de nouveaux.
- Ne pas changer de stack, introduire de dépendance ou refondre une partie sans nécessité démontrée.
- Ne pas modifier les règles d'un jeu sans demande explicite ; en cas d'ambiguïté, privilégier la règle existante et signaler l'hypothèse retenue.

## 3. Direction artistique (DA)

- Conserver l'identité visuelle rétro gaming déjà présente : ne pas inventer une nouvelle DA.
- Respecter la palette, les typographies, les icônes, les formes, les bordures, les ombres, les animations, les espacements et les conventions de navigation du projet.
- Utiliser en priorité les composants et tokens du design system existant. Si un élément manque, le créer dans le même langage visuel et le rendre réutilisable lorsque pertinent.
- Harmoniser les tables de jeu, les cartes, les boutons, les avatars, les états actifs/inactifs, les messages et les transitions entre les jeux, sans effacer leur identité propre.
- Préserver les repères visuels et les interactions existantes ; ne pas ajouter d'effets décoratifs qui nuisent à la lisibilité ou aux performances.
- Ne pas remplacer un écran fonctionnel par une maquette statique.

## 4. Règle prioritaire : jouer sans scroller

Toute interface de partie doit être conçue pour tenir dans la zone réellement visible à l'écran, sans défilement vertical ni horizontal de la page pour effectuer une action de jeu ou consulter les informations essentielles.

- La table de jeu, les cartes manipulables, la main du joueur, les actions nécessaires, le joueur actif et les informations indispensables doivent rester visibles et accessibles simultanément, selon les besoins du jeu.
- Donner la priorité à la zone de jeu. Réduire les en-têtes, marges, panneaux secondaires et décorations qui consomment inutilement de la hauteur.
- Sur le web, tenir compte de la hauteur disponible (par exemple `100dvh` lorsque pertinent) ; sur mobile, tenir compte des safe areas, de l'orientation et des barres système. Utiliser les primitives adaptées à la stack existante.
- Adapter la disposition à la largeur ET à la hauteur : utiliser des colonnes sur desktop lorsque cela libère de l'espace, des panneaux compacts sur mobile, des cartes redimensionnables avec proportions conservées et des grilles responsives.
- Ne jamais masquer un débordement avec `overflow: hidden` si cela coupe du contenu nécessaire pour jouer. Ne pas résoudre le problème en rendant les cartes ou les commandes illisibles.
- Les informations secondaires (historique détaillé, règles, paramètres, aide) peuvent être placées dans des panneaux ou fenêtres dédiés et y défiler si nécessaire. Les écrans hors partie ne sont pas soumis à une interdiction absolue de défilement.
- Lorsqu'un format d'écran exceptionnel rend toutes les contraintes incompatibles, privilégier une action accessible, une vue compacte ou une orientation alternative clairement proposée ; signaler la limite au lieu de prétendre qu'elle n'existe pas.

## 5. Responsive et accessibilité

- Concevoir pour desktop, tablette et mobile, en portrait et paysage lorsque pris en charge.
- Tester aussi les petites hauteurs d'écran et les configurations avec plusieurs joueurs ou beaucoup de cartes.
- Conserver des textes lisibles, des cibles tactiles suffisamment grandes, un contraste correct et des états focus visibles lorsque le clavier est pris en charge.
- Ne pas communiquer un état uniquement par la couleur ; compléter par un texte, une icône ou un autre indice.
- Garder les animations courtes, utiles à la compréhension des actions et non bloquantes ; respecter les préférences de réduction des animations lorsque disponibles.

## 6. Logique de jeu et multijoueur

- Le serveur doit rester la source de vérité pour les règles et l'état partagé lorsque l'architecture est client/serveur.
- Valider les actions, le tour, les cartes détenues, les autorisations et les cas limites côté serveur ; les validations client améliorent uniquement l'ergonomie.
- Synchroniser les joueurs après chaque action et gérer les événements concurrents, les doublons, les actions obsolètes et les reconnexions selon les mécanismes du projet.
- Préserver la confidentialité des mains des adversaires et ne pas envoyer de données privées inutiles aux autres clients.
- Ne pas casser les parties existantes, les salons, les autres jeux ou les contrats réseau sans nécessité ; adapter ensemble le client et le serveur si un contrat change.

## 7. Qualité et vérifications

- Limiter les modifications au périmètre demandé et éviter les refactorisations sans rapport avec la tâche.
- Respecter les conventions de nommage, le typage et l'organisation du dépôt.
- Ne pas dupliquer inutilement les règles ou la logique métier.
- Ajouter ou mettre à jour les tests des règles modifiées, y compris les actions invalides et les cas limites.
- Exécuter les vérifications disponibles : tests, lint, vérification des types et build, selon les scripts du dépôt.
- Pour chaque modification d'interface de jeu, vérifier si possible les formats suivants : 360 × 640, 390 × 844, 844 × 390, 768 × 1024, 1280 × 720, 1366 × 768 et 1920 × 1080 (dimensions indicatives de viewport).
- Vérifier que l'intégralité des commandes nécessaires reste utilisable, que le contenu n'est pas tronqué et que la page de partie ne nécessite aucun défilement dans les formats pris en charge. Tester les états de jeu les plus chargés, pas uniquement l'écran initial.
- Utiliser les outils de test visuel ou d'automatisation déjà disponibles ; ne pas prétendre avoir effectué une vérification qui n'a pas été exécutée.

## 8. Critères de fin de tâche

Une tâche est terminée lorsque les fonctionnalités demandées sont implémentées, la DA existante est respectée, les écrans de partie restent jouables sans scroll dans les formats pris en charge, et les vérifications pertinentes ont été effectuées autant que possible.

Dans le compte rendu final, indiquer brièvement les fichiers modifiés, les changements apportés, les tests réellement exécutés, les hypothèses, les limites et les éventuels blocages. Ne pas annoncer une validation complète si elle n'a pas été réalisée.
