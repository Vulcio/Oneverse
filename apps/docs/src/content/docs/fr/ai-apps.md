---
title: Applications d'IA
description: Connecter Claude, ChatGPT, Codex ou une autre application d'IA à votre Oneverse, pour qu'elle trouve vos chants, vos déroulés, votre calendrier et vos diapositives à votre place.
---

Une application d'IA comme Claude, ChatGPT ou Codex peut utiliser votre Oneverse pour vous : trouver un chant et lire sa grille, parcourir vos déroulés et vos recueils, vous dire quand vous jouez la prochaine fois, ou lire les diapositives d'une présentation. Elle se connecte par l'adresse **MCP** de Oneverse (le Model Context Protocol, que ces applications parlent), et elle agit en votre nom : elle voit exactement ce que vous pouvez voir, rien de plus.

Pour l'instant, une application d'IA ne fait que lire. Elle ne peut rien changer, ajouter ni supprimer.

## Connecter une application

1. Trouvez l'adresse de Oneverse : dans Oneverse, **Paramètres** > **Compte** > **Applications connectées** l'affiche, avec **Copier**. C'est l'adresse de l'API de votre serveur suivie de `/mcp`, comme `https://api.oneverse.top/mcp`.
2. Ajoutez-la à votre application d'IA, là où elle permet d'ajouter un connecteur ou un serveur MCP :
   - **Claude** (claude.ai, les applications de bureau et mobiles) : dans ses paramètres, ajoutez un connecteur personnalisé avec cette adresse.
   - **Claude Code** : `claude mcp add --transport http oneverse https://api.oneverse.top/mcp`, puis `/mcp` pour vous connecter.
   - **Codex** : `codex mcp add oneverse --url https://api.oneverse.top/mcp`, puis `codex mcp login oneverse`.
   - **ChatGPT** et les autres : là où ils ajoutent un connecteur ou un serveur MCP par son adresse.
3. L'application ouvre la page de connexion de Oneverse. Connectez-vous s'il le faut ; Oneverse demande alors s'il faut laisser l'application utiliser votre Oneverse, et dit ce qu'elle pourra faire. Choisissez **Autoriser**, et vous revenez dans l'application.

Quand une application s'est nommée elle-même en se connectant, sans preuve de sa provenance, Oneverse le signale : ne l'autorisez que si vous venez vous-même de commencer à la connecter.

## Ce qu'elle peut faire

- Trouver des chants (par titre, paroles, artiste, tonalité…), et en lire un : sa grille en ChordPro, sa tonalité, son tempo, sa mesure et ses crédits.
- Lister vos recueils et lire les chants de l'un d'eux.
- Lister vos déroulés, à venir ou tous, et en lire un : ses chants dans l'ordre, avec leurs tonalités, et ses autres éléments.
- Lire votre calendrier : les dates où vous êtes prévu, vos réponses et vos postes, et l'équipe d'une date.
- Lister vos présentations et lire les diapositives et notes de l'une d'elles.
- Lire des passages des Bibles que votre serveur a importées.

Chaque réponse renvoie à la page dans Songverse, Oneverse Plan ou Oneverse Slides, pour l'ouvrir là. Les adresses e-mail des autres ne figurent jamais dans une réponse.

## Retirer une application

**Paramètres** > **Compte** > **Applications connectées** liste les applications que vous avez autorisées, quand vous l'avez fait et quand elles se sont connectées pour la dernière fois. **Retirer**, puis **Retirer l'accès**, en arrête une tout de suite : elle doit vous redemander pour revenir.

<div data-audience="admin">

## Pour les administrateurs

**Administration** > **Agents** peut couper les applications d'IA pour tout le monde, ou n'autoriser que celles de certains hôtes (voir [Administration](/fr/admin/#agents)).

</div>
