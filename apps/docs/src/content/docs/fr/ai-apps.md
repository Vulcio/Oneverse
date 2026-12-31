---
title: Applications d'IA
description: Connecter Claude, ChatGPT, Codex ou une autre application d'IA à votre Oneverse, pour qu'elle trouve vos chants, vos déroulés, votre calendrier et vos diapositives, et ajoute des chants, prépare vos déroulés, réponde pour vos dates, planifie des événements et crée des présentations à votre place.
---

Une application d'IA comme Claude, ChatGPT ou Codex peut utiliser votre Oneverse pour vous : trouver un chant et lire sa grille, parcourir vos déroulés et vos recueils, vous dire quand vous jouez la prochaine fois, ou lire les diapositives d'une présentation. Si vous l'y autorisez, elle peut aussi ajouter des chants, préparer vos déroulés, répondre pour vos dates, planifier les événements de vos équipes et créer des présentations. Elle se connecte par l'adresse **MCP** de Oneverse (le Model Context Protocol, que ces applications parlent), et elle agit en votre nom : elle voit et fait exactement ce que vous pouvez, rien de plus. Elle ne supprime jamais un chant, un déroulé, un événement ni une présentation.

## Connecter une application

1. Trouvez l'adresse de Oneverse : dans Oneverse, **Paramètres** > **Compte** > **Applications connectées** l'affiche, avec **Copier**. C'est l'adresse de l'API de votre serveur suivie de `/mcp`, comme `https://api.oneverse.top/mcp`.
2. Ajoutez-la à votre application d'IA, là où elle permet d'ajouter un connecteur ou un serveur MCP :
   - **Claude** (claude.ai, les applications de bureau et mobiles) : dans ses paramètres, ajoutez un connecteur personnalisé avec cette adresse.
   - **Claude Code** : `claude mcp add --transport http oneverse https://api.oneverse.top/mcp`, puis `/mcp` pour vous connecter.
   - **Codex** : `codex mcp add oneverse --url https://api.oneverse.top/mcp`, puis `codex mcp login oneverse`.
   - **ChatGPT** et les autres : là où ils ajoutent un connecteur ou un serveur MCP par son adresse.
3. L'application ouvre la page de connexion de Oneverse. Connectez-vous s'il le faut ; Oneverse demande alors s'il faut laisser l'application utiliser votre Oneverse, et dit ce qu'elle pourra faire : seulement lire, ou aussi ajouter et modifier des chants, des déroulés, des présentations et votre calendrier, selon ce que l'application a demandé. Choisissez **Autoriser**, et vous revenez dans l'application.

Quand une application s'est nommée elle-même en se connectant, sans preuve de sa provenance, Oneverse le signale : ne l'autorisez que si vous venez vous-même de commencer à la connecter.

## Ce qu'elle peut faire

- Trouver des chants (par titre, paroles, artiste, tonalité…), et en lire un : sa grille en ChordPro, sa tonalité, son tempo, sa mesure et ses crédits, et combien de fois chacune de vos équipes l'a chanté (les 3, 6 et 12 derniers mois, depuis toujours, et la dernière fois).
- Lister vos recueils et lire les chants de l'un d'eux.
- Lister vos déroulés, à venir ou tous, et en lire un : ses chants dans l'ordre, avec leurs tonalités, et ses autres éléments.
- Lire votre calendrier : les dates où vous êtes prévu, vos réponses et vos postes, l'équipe d'une date, et les places libres que vous pourriez prendre. Si vous gérez une équipe, la réponse de chaque membre pour une date.
- Lire vos organisations : leurs équipes et leurs postes, leurs membres (noms seulement), leurs sites et types d'événement, et les dates de leurs [événements](/fr/organizations/#événements) avec qui est prévu dans chaque équipe.
- Lister vos présentations et lire les diapositives, les notes et les mouvements de l'une d'elles, et les mises en page dont une diapositive peut être faite. Vérifier une présentation : mots trop longs pour leur place, éléments l'un sur l'autre, couleurs trop proches pour être lues, diapositives qui se chevauchent sur le canevas.
- Lire des passages des Bibles que votre serveur a importées.

Si vous la laissez modifier, elle peut aussi :

- Ajouter un chant à votre bibliothèque, ou à celle d'une équipe dont vous êtes membre, depuis du ChordPro ou une grille tapée avec les accords au-dessus des paroles, avec sa tonalité, son tempo et ses crédits.
- Modifier un chant que vous pouvez modifier : ses détails, ou toute sa grille.
- Étiqueter vos chants avec des thèmes, temps de l'année, occasions et genres de la liste intégrée (voir [Étiquettes](/fr/library/#étiquettes)), en français ou en anglais : un par un, ou plusieurs à la suite quand vous lui demandez d'étiqueter un recueil ou votre bibliothèque. Les changements d'étiquettes ne sont pas dans l'historique du chant ; l'application peut les retirer.
- Lire les catalogues de recueils ; pour un admin du serveur, étiqueter leurs entrées et donner leurs références bibliques, à partir des paroles des chants d'un recueil importé du catalogue. Qui démarre un chant à partir d'une entrée reçoit ses étiquettes, et les chants déjà démarrés à partir d'elle gagnent les nouveaux.
- Créer un déroulé (le vôtre, ou celui d'une équipe dont vous êtes administrateur), le renommer ou changer sa date.
- Ajouter à un déroulé des chants dans la tonalité voulue, des diapositives de texte, une présentation ou un passage biblique ; changer la tonalité, le tempo ou les notes d'un chant dans le déroulé ; changer l'ordre des éléments ; en retirer un (le chant reste dans la bibliothèque).
- Répondre pour une date à votre place (**Inscrit**, **Si besoin** ou **Pas disponible**, avec une note), accepter ou refuser une place qu'on vous a donnée, prendre une place libre, ou ajouter des jours d'absence.
- Pour une équipe que vous gérez : créer un événement (une fois, ou toutes les quelques semaines, avec les postes qu'il demande), le modifier, annuler une date ou changer son heure, et mettre des membres dans l'équipe d'une date ou les en retirer. Ils sont sollicités et prévenus comme quand vous le faites.
- Pour une organisation dont vous êtes administrateur : créer un [événement](/fr/organizations/#événements) pour plusieurs de ses équipes à la fois, avec son responsable et ce qu'il demande à chaque équipe, le modifier, annuler une date ou la déplacer à un autre jour pour toutes les équipes, et ajouter une équipe. Son responsable peut modifier son événement de la même façon. L'équipe de chaque date se remplit comme pour une équipe que vous gérez. Les membres, les rôles et les réglages de l'organisation restent dans Oneverse.
- Créer une présentation dans Oneverse Slides, aux couleurs de votre équipe : des diapositives tirées des mises en page, ou de sa propre conception, avec du texte, des formes et des boutons qui ouvrent une autre diapositive ; des sujets disposés sur un même [canevas](/fr/slides/#le-canevas) que la vue survole ; des [animations et transitions](/fr/slides/#animations-et-transitions). Elle vérifie son travail au fur et à mesure.
- Modifier une présentation que vous pouvez modifier : ajouter des diapositives, en changer ou en copier une, les mettre dans un autre ordre, en retirer, et changer ce qui s'y trouve, leurs fonds et leurs mouvements. Tout reste modifiable dans Oneverse Slides.
- Pour une équipe que vous gérez : ajouter les chants qu'elle a chantés par le passé, depuis un tableur que vous lui donnez (un export de l'outil de planification utilisé avant, une liste tenue à la main). Elle relie chaque ligne à un chant par son numéro dans un recueil (JEM0850), son numéro CCLI ou son titre, et vous montre ce qu'elle a trouvé et ce qu'elle n'a pas trouvé avant d'ajouter quoi que ce soit. Un numéro d'un recueil créé depuis un catalogue que personne n'a encore démarré est démarré, comme le fait Démarrer dans le recueil, et l'aperçu liste d'abord ces chants. Un chant introuvable est gardé par son titre et, si vous le voulez, demandé dans les [Demandes](/fr/library/#demandes) ; une fois ajouté, ses passages comptent pour lui. Elle peut aussi créer un **set passé** pour chaque date, celui de l'équipe, avec ses chants dans l'ordre du fichier (un chant demandé y reste une demande, remplacée par le chant une fois ajouté, retirée si la demande est refusée) : ces sets sont archivés comme tout set ancien, et tout l'import, sets compris, peut être annulé. Pour une église, les sets passés peuvent être ceux de l'organisation, modifiés par l'équipe (voir [Le déroulé d'une organisation](/fr/sets/#le-déroulé-dune-organisation)), si vous êtes l'un de ses administrateurs ou avez **Gérer les déroulés de l'organisation**. Les chants qu'elle demande sont alors aussi dans les Demandes de l'organisation, pas celles de l'équipe. Les chants des dates passées de votre équipe qui ont un déroulé sont comptés tout seuls, chaque date une fois passée. Chaque import peut être retiré en entier.
- Trouver des [images libres](/fr/slides/#images-libres) et les mettre sur les diapositives, toujours avec le nom de leur auteur. Vos propres images, vous les ajoutez dans Oneverse Slides ; elle peut ensuite s'en servir sur les diapositives.

Chaque modification d'un chant faite par une application d'IA figure dans l'**Historique** du chant, marquée du nom de l'application (« Brice via Claude »), et s'y annule comme les autres. L'**Historique** d'une présentation fait de même : il montre les diapositives que l'application a ajoutées ou modifiées, et restaure ce qui était là avant (voir [Historique](/fr/slides/#historique)).

Chaque réponse renvoie à la page dans Songverse, Oneverse Plan ou Oneverse Slides, pour l'ouvrir là. Les adresses e-mail des autres ne figurent jamais dans une réponse. Les présentations de Oneverse Slides ne se lisent que par ceux à qui Slides est ouvert.

## Requêtes toutes prêtes

Oneverse donne aux applications d'IA quelques requêtes écrites pour ce qu'on demande le plus souvent. Les applications qui affichent les requêtes d'un serveur les proposent comme commandes ou dans un menu (dans Claude, sous le connecteur) :

- **Ce qui m'attend** : vos prochaines dates, ce qui attend encore votre réponse, et les déroulés à préparer.
- **Trouver un chant** : par son titre, une ligne de ses paroles ou son thème.
- **Préparer un déroulé** : des chants pour une date à venir qui vont avec un thème, sans répéter ce qui a été joué récemment, ajoutés une fois que vous êtes d'accord.
- **Ajouter un chant depuis ses paroles et accords** : collés de n'importe où, d'abord cherchés dans votre bibliothèque.
- **Répondre pour mes dates** : passe en revue les dates sans réponse, et ajoute vos jours d'absence.
- **Remplir l'équipe d'une date** : pour une équipe que vous gérez, qui peut venir et une proposition pour chaque poste.
- **Créer une présentation** : vos notes changées en présentation, montrée d'abord sous forme de plan.

Celles qui modifient quelque chose ne viennent qu'avec une application que vous laissez modifier, et celle des présentations seulement là où Oneverse Slides vous est ouvert. L'application vous montre toujours ce qu'elle va faire et attend votre accord avant d'ajouter, de répondre ou de mettre quelqu'un dans une équipe.

## Pour les développeurs et les agents

- [llms.txt](https://docs.oneverse.top/llms.txt) liste cette documentation pour les applications d'IA, et [llms-full.txt](https://docs.oneverse.top/llms-full.txt) réunit toutes les pages (en anglais) dans un seul fichier.
- [La compétence Oneverse](https://docs.oneverse.top/skills/oneverse/SKILL.md) explique à un agent comment bien utiliser les outils de Oneverse : ses mots, quoi lire d'abord, quand vous demander. Ajoutez-la à une application qui prend des compétences (Claude, Claude Code, Codex).

## Retirer une application

**Paramètres** > **Compte** > **Applications connectées** liste les applications que vous avez autorisées, si chacune ne fait que lire ou modifie aussi vos chants, déroulés, calendrier et présentations, quand vous l'avez fait et quand elles se sont connectées pour la dernière fois. **Retirer**, puis **Retirer l'accès**, en arrête une tout de suite : elle doit vous redemander pour revenir.

<div data-audience="admin">

## Pour les administrateurs

**Administration** > **Agents** peut couper les applications d'IA pour tout le monde, ou n'autoriser que celles de certains hôtes (voir [Administration](/fr/admin/#agents)).

</div>
