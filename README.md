# Workout tracker

![Tests](https://github.com/carsontownsend601-cyber/workout-tracker/actions/workflows/test.yml/badge.svg)

A mobile-first web app for logging lifts and nutrition. It runs in the browser with no build step and syncs each user's data through Firebase.

**Live site:** https://carsontownsend601-cyber.github.io/workout-tracker/

## Why I built it

I wanted one place to track a two-day lifting split and a lean-bulk diet while eating at Ohio State dining halls. Existing apps either didn't know the dining menus or didn't apply progressive overload rules automatically.

## Features

**Lift log**
- Two-day split (anterior and posterior) with an editable plan per exercise: sets, rep range, starting weight and increment.
- Automatic double progression. When every set reaches the top of the rep range, the next session prefills the weight plus the increment.
- Progress charts for top weight, estimated 1RM and volume, per exercise.
- Training calendar with a streak count.

**Calories**
- Food log with macros and six optional micronutrients, saved foods and saved meals.
- Ohio State dining menus by location and meal, loaded from `osu-menus.json`.
- Water tracking against a daily goal.
- Goal calculator that sets calorie, macro and micro targets from body stats.
- Weigh-in log with a 7-day average, measured weekly rate and the rate the calorie goal predicts.

## Models

All formulas live in [`calc.js`](calc.js) and are covered by tests in [`test/calc.test.js`](test/calc.test.js).

| Quantity | Model |
| --- | --- |
| Estimated 1RM | Epley: `w × (1 + reps / 30)` |
| Volume | `Σ weight × reps` over an exercise's sets in one session |
| Next session weight | Double progression: add the increment once all planned sets hit the top rep |
| Maintenance calories | Mifflin-St Jeor BMR × activity factor, rounded to 10 kcal |
| Macros | Protein 1 g per lb, fat 25% of calories, carbs fill the rest |
| Expected weight change | `offset × 7 / 3500` lb per week |
| Measured weight change | Change in the 7-day average weight per week |

## Tech

- Vanilla JavaScript ES modules, HTML and CSS. No framework and no build step.
- Firebase Authentication (Google sign-in) and Cloud Firestore.
- Hand-drawn SVG charts.
- Hosted on GitHub Pages.
- Tests run with Node's built-in test runner on every push through GitHub Actions.

## Data and security

Each user's data lives under `users/{uid}` in Firestore. The [security rules](firestore.rules) allow reads and writes only when the signed-in user's ID matches that path. The Firebase config in `firebase.js` is public by design; the rules are what protect the data.

## Run it locally

ES modules need a web server, so opening `index.html` directly won't work.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Run the tests

Requires Node 22 or later. No packages to install.

```sh
npm test
```

## Project layout

| File | Contents |
| --- | --- |
| `index.html` | Page markup and tab routing |
| `lift.js` | Lift log, progress charts, calendar and plan editor |
| `calories.js` | Food log, dining menus, goals and weigh-ins |
| `calc.js` | Pure calculations shared by both apps |
| `firebase.js` | Sign-in and Firestore setup |
| `firestore.rules` | Per-user access rules |
| `osu-menus.json` | Dining hall menu and nutrition data |
| `styles.css` | Styles |
