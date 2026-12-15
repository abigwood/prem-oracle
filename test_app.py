import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class PremOracleTests(unittest.TestCase):
    def test_required_files_exist(self):
        for name in (
            "index.html", "reset-cache.html", "styles.css", "app.js", "manifest.webmanifest", "sw.js",
            "data/fixtures.json", "scripts/build_fixtures.py", "worker/src/worker.js",
        ):
            self.assertTrue((ROOT / name).exists(), name)

    def test_app_shell_is_prem_oracle(self):
        html = (ROOT / "index.html").read_text()
        manifest = (ROOT / "manifest.webmanifest").read_text()
        sw = (ROOT / "sw.js").read_text()
        self.assertIn("Prem Oracle", html)
        self.assertIn("Prem Oracle", manifest)
        # The cache version is asserted as an invariant rather than a literal:
        # what matters at a bump is that all four move together, and a literal
        # here only ever means one more file to edit and one more chance to
        # ship a shell pointing at a stale asset.
        app = (ROOT / "app.js").read_text()
        version = re.search(r'styles\.css\?v=(\d{8}[a-z]?)', html).group(1)
        self.assertIn(f"app.js?v={version}", html)
        self.assertIn(f"prem-oracle-v1-{version}", sw)
        self.assertIn(f'styles.css?v={version}', sw)
        self.assertIn(f'app.js?v={version}', sw)
        self.assertIn(f'const APP_BUILD = "{version}";', app)
        self.assertIn("https://prem-oracle-window.abigwood.workers.dev", html)
        self.assertIn("vendor/capacitor/push-notifications.js", html)
        self.assertIn("vendor/capacitor/share.js", html)
        self.assertIn("vendor/capacitor/share.js", sw)

    def test_fixture_json_has_full_season(self):
        data = json.loads((ROOT / "data/fixtures.json").read_text())
        fixtures = data["fixtures"]
        self.assertEqual(data["competition"], "Premier League")
        self.assertEqual(data["season"], "2026/27")
        self.assertEqual(len(fixtures), 380)
        self.assertEqual(len({fixture["id"] for fixture in fixtures}), 380)
        self.assertEqual({fixture["matchday"] for fixture in fixtures}, set(range(1, 39)))
        for matchday in range(1, 39):
            self.assertEqual(sum(1 for fixture in fixtures if fixture["matchday"] == matchday), 10)
        self.assertTrue(all(fixture.get("venue") for fixture in fixtures))

    def test_opening_and_final_fixtures_seeded(self):
        fixtures = json.loads((ROOT / "data/fixtures.json").read_text())["fixtures"]
        first = fixtures[0]
        last = fixtures[-1]
        self.assertEqual(first["player1"], "Arsenal")
        self.assertEqual(first["player2"], "Coventry City")
        self.assertEqual(first["venue"], "Emirates Stadium")
        self.assertEqual(first["startAt"], "2026-08-21T20:00:00+01:00")
        self.assertEqual(last["player1"], "Sunderland")
        self.assertEqual(last["player2"], "Manchester City")
        self.assertEqual(last["venue"], "Stadium of Light")
        self.assertEqual(last["matchday"], 38)

    def test_score_ui_is_football_specific(self):
        app = (ROOT / "app.js").read_text()
        css = (ROOT / "styles.css").read_text()
        self.assertIn("Predict the scores", app)
        self.assertIn("data-score-window", app)
        self.assertIn("data-score-step", app)
        self.assertIn("data-lock-score", app)
        self.assertIn("calendarHref", app)
        self.assertIn("Your prediction:", app)
        self.assertIn("fixture-calendar", app)
        self.assertIn("match-intel-strip", css)
        self.assertIn("oracle-prob", css)
        self.assertIn("form-guide", css)
        self.assertIn("fixtureDayDiff(match) > 7", app)
        self.assertIn("flash-error", css)
        self.assertIn("setupNativePushNotifications", app)
        self.assertIn("/push-token", app)
        self.assertIn("teamIntel", app)
        self.assertNotIn("VENUE_OUTLOOK", app)  # v1.9: real WeatherKit forecasts only
        self.assertIn(".team-crest", css)
        self.assertIn("TEAM_MARKERS", app)
        self.assertIn('"Arsenal": { bg: "#E20613"', app)
        self.assertIn('"Coventry City": { bg: "#77BBE8"', app)
        self.assertIn(".score-picker", css)
        self.assertIn(".score-step", css)
        self.assertNotIn("COMMON_SCORES", app)
        self.assertNotIn("data-custom-score", app)
        self.assertNotIn("Gentlemen", app)
        self.assertNotIn("Ladies", app)
        self.assertNotIn("set score", app.lower())

    def test_scoring_rules_are_football_tiers(self):
        app = (ROOT / "app.js").read_text()
        logic = (ROOT / "worker/src/logic.js").read_text()
        # v1.10 E: the Rules scoring table — each tier wears its points badge.
        self.assertIn('rule(5, true, "Exact score"', app)
        self.assertIn('rule(2, false, "Correct draw, wrong score"', app)
        self.assertIn('rule(2, false, "Correct winner and goal difference"', app)
        self.assertIn('rule(1, false, "Correct winner only"', app)
        self.assertIn('rule(0, false, "Wrong result or no pick"', app)
        self.assertIn("Match data:", app)
        self.assertIn("football-data.org", app)
        self.assertIn("Football data provided by the Football-Data.org API", app)
        self.assertIn("predictedOutcome === 0 && actualOutcome === 0", logic)
        self.assertIn("pick.p1 - pick.p2 === actual.p1 - actual.p2", logic)
        self.assertIn("pts: 1", logic)

    def test_worker_and_storage_are_separate_from_sw19(self):
        app = (ROOT / "app.js").read_text()
        worker = (ROOT / "worker/src/worker.js").read_text()
        wrangler = (ROOT / "worker/wrangler.toml").read_text()
        self.assertIn("prem_oracle_uid", app)
        self.assertIn("prem-oracle-window", worker)
        self.assertIn('name = "prem-oracle-window"', wrangler)
        self.assertIn('settlement: "manual"', worker)
        self.assertNotIn("wimbledon_oracle", app)
        self.assertNotIn("wimbledon-oracle-window", worker)
        self.assertNotIn("wimbledon.com/graphql", worker)
        self.assertFalse((ROOT / "scripts/sync_official.py").exists())

    def test_fixture_builder_uses_official_premier_league_source(self):
        script = (ROOT / "scripts/build_fixtures.py").read_text()
        self.assertIn("premierleague.com/en/news/4675097", script)
        self.assertIn("expected 380 fixtures", script)
        self.assertNotIn("api_key", script.lower())


class Phase2WiringTests(unittest.TestCase):
    """v1.1 phase 2: real forecast/form, per-league nicknames, universal links."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.entitlements = (ROOT / "ios/App/App/App.entitlements").read_text()

    def test_forecast_is_real_data_only(self):
        # No "Illustrative" copy anywhere, and no client-side probability fallback.
        self.assertNotIn("Illustrative", self.app)
        self.assertNotIn("function matchProbabilities", self.app)
        self.assertIn("Forecast unavailable", self.app)
        self.assertIn("hasProbabilities", self.app)

    def test_form_guide_reads_real_team_intel(self):
        self.assertIn("teamIntel", self.app)
        self.assertIn("data.teams", self.app)
        self.assertNotIn("Illustrative form", self.app)

    def test_worker_exposes_teams_block(self):
        self.assertIn("teams: cache.intel.teams", self.worker)

    def test_per_league_nickname_endpoint_and_control(self):
        self.assertIn('path === "/league/nick"', self.worker)
        self.assertIn("updateLeagueNick", self.worker)
        self.assertIn("/league/nick", self.app)
        self.assertIn("Change my name in this league", self.app)
        self.assertIn("data-league-nick", self.app)

    def test_universal_links_wired(self):
        self.assertIn("applinks:abigwood.github.io", self.entitlements)
        self.assertIn("associated-domains", self.entitlements)
        self.assertIn("appUrlOpen", self.app)
        self.assertIn("setupNativeUniversalLinks", self.app)

    def test_official_pl_team_codes(self):
        codes = {
            "Arsenal": "ARS", "Aston Villa": "AVL", "AFC Bournemouth": "BOU",
            "Brentford": "BRE", "Brighton & Hove Albion": "BHA", "Chelsea": "CHE",
            "Coventry City": "COV", "Crystal Palace": "CRY", "Everton": "EVE",
            "Fulham": "FUL", "Hull City": "HUL", "Ipswich Town": "IPS",
            "Leeds United": "LEE", "Liverpool": "LIV", "Manchester City": "MCI",
            "Manchester United": "MUN", "Newcastle United": "NEW",
            "Nottingham Forest": "NFO", "Sunderland": "SUN", "Tottenham Hotspur": "TOT",
        }
        for name, code in codes.items():
            self.assertIn(f'"{name}": "{code}"', self.app)
        # Abbreviations everywhere resolve through teamCode(); the badge no longer
        # renders raw initials (which produced "CC", "HC", "MU").
        self.assertIn("escapeHTML(teamCode(name))", self.app)
        self.assertNotIn("escapeHTML(teamInitials(name))", self.app)


PROMOTED_TEAMS = {"Coventry City", "Hull City", "Ipswich Town"}


class ForecastIntelTests(unittest.TestCase):
    """Validate the forecast intel that build_intel.mjs wires into fixtures.json."""

    # Two different claims, and the difference is the whole point.
    #
    # SEED is what ratingFromSeason() can produce: a rating derived from last
    # season's record, clamped to RATING.MIN..RATING.MAX, with a division
    # penalty applied to a promoted side so it starts below the establishment.
    # It describes a rating no current-season result has touched yet.
    #
    # LIVE is what a rating may plausibly be AFTER applyCurrentSeasonElo() has
    # fed real results through updatedElo(), which rounds without re-clamping.
    # Any seeded ordering — including a promoted side's handicap — is a
    # starting position, not an invariant: results are allowed to overturn it.
    SEED_MIN, SEED_MAX = 1320, 1900
    SEED_PROMOTED_MAX = 1700
    LIVE_MIN, LIVE_MAX = 1200, 2100

    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "data/fixtures.json").read_text())

    def test_model_metadata_present(self):
        self.assertRegex(self.data["modelVersion"], r"^\d+\.\d+\.\d+$")
        self.assertTrue(self.data.get("generatedAt"))
        self.assertEqual(self.data["forecast"]["version"], self.data["modelVersion"])

    def test_every_fixture_has_sane_probabilities(self):
        for fixture in self.data["fixtures"]:
            probs = fixture.get("probabilities")
            self.assertIsInstance(probs, list, fixture["id"])
            self.assertEqual(len(probs), 3, fixture["id"])
            self.assertTrue(all(isinstance(p, int) for p in probs), fixture["id"])
            self.assertEqual(sum(probs), 100, fixture["id"])
            home, draw, away = probs
            self.assertLessEqual(max(home, away), 75, fixture["id"])  # favourites capped
            self.assertGreaterEqual(draw, 12, fixture["id"])
            self.assertLessEqual(draw, 32, fixture["id"])

    def test_teams_block_covers_all_20_clubs(self):
        teams = self.data["teams"]
        fixture_teams = set()
        for fixture in self.data["fixtures"]:
            fixture_teams.add(fixture["homeTeam"])
            fixture_teams.add(fixture["awayTeam"])
        self.assertEqual(len(teams), 20)
        self.assertEqual(set(teams), fixture_teams)

    def test_team_form_strings_are_six_results(self):
        for name, intel in self.data["teams"].items():
            form = intel["form"]
            self.assertEqual(len(form), 6, name)
            self.assertTrue(all(ch in "WDL" for ch in form), name)

    def test_team_ratings_in_sane_range(self):
        # 1320-1900 is the SEED clamp: ratingFromSeason() bounds a rating
        # derived from last season's record to RATING.MIN..RATING.MAX. It is
        # not a bound on the model. applyCurrentSeasonElo() then feeds real
        # current-season results through updatedElo() and rounds the result
        # WITHOUT re-clamping, so a side with games played this season may
        # legitimately climb above the seed ceiling or fall below its floor.
        # Asserting the seed band against a live rating is a stale test, not a
        # caught defect — so the band a rating is held to depends on whether
        # the current season has moved it yet.
        for name, intel in self.data["teams"].items():
            self.assertIsInstance(intel["rating"], int, name)
            if intel.get("playedCurrent"):
                self.assertGreaterEqual(intel["rating"], self.LIVE_MIN, name)
                self.assertLessEqual(intel["rating"], self.LIVE_MAX, name)
            else:
                self.assertGreaterEqual(intel["rating"], self.SEED_MIN, name)
                self.assertLessEqual(intel["rating"], self.SEED_MAX, name)

    def test_promoted_teams_get_plausible_ratings(self):
        teams = self.data["teams"]
        top_rating = max(t["rating"] for t in teams.values())
        for name in PROMOTED_TEAMS:
            # True of a promoted side whatever the season has done to it: it is
            # in the league, its rating is a whole number, and the intel still
            # records where the rating came from.
            self.assertIn(name, teams)
            intel = teams[name]
            rating = intel["rating"]
            self.assertIsInstance(rating, int, name)
            self.assertIn("Championship", intel["basis"], name)

            if intel.get("playedCurrent"):
                # Real results have already moved this rating. The seed handicap
                # was a starting position, not a promise: a promoted side that
                # starts well may legitimately pass 1700, and may legitimately
                # be the strongest rating in the league. Only live-Elo sanity
                # applies now — asserting the handicap here would be asserting
                # that promoted teams are not allowed to do well.
                self.assertGreaterEqual(rating, self.LIVE_MIN, name)
                self.assertLessEqual(rating, self.LIVE_MAX, name)
            else:
                # Seeded from the Championship and not yet played: a plausible
                # newcomer band, and below the establishment by construction —
                # ratingFromSeason() applies RATING.DIVISION_PENALTY.
                self.assertGreaterEqual(rating, self.SEED_MIN, name)
                self.assertLessEqual(rating, self.SEED_PROMOTED_MAX, name)
                self.assertLess(rating, top_rating, name)


class NativeShareAndCalendarTests(unittest.TestCase):
    """v1.1.1: the two App Store buttons that silently did nothing on iPhone."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()

    def test_share_plugin_is_vendored_and_loaded(self):
        self.assertTrue((ROOT / "vendor/capacitor/share.js").exists())
        self.assertIn('registerPlugin(\'Share\'', (ROOT / "vendor/capacitor/share.js").read_text())
        self.assertIn("vendor/capacitor/share.js", self.html)

    def test_filesystem_plugin_is_vendored_for_the_share_card(self):
        # @capacitor/share takes files as file:// URLs, so the PNG has to be
        # written to disk before iOS can be offered it.
        plugin = ROOT / "vendor/capacitor/filesystem.js"
        self.assertTrue(plugin.exists())
        self.assertIn("registerPlugin('Filesystem'", plugin.read_text())
        self.assertIn("vendor/capacitor/filesystem.js", self.html)
        self.assertIn("vendor/capacitor/filesystem.js", (ROOT / "sw.js").read_text())
        deps = json.loads((ROOT / "package.json").read_text())["dependencies"]
        self.assertIn("@capacitor/filesystem", deps)
        # The native project has to carry the Swift half of it too.
        self.assertIn("CapacitorFilesystem", (ROOT / "ios/App/CapApp-SPM/Package.swift").read_text())

    def test_native_share_goes_through_the_capacitor_plugin(self):
        self.assertIn("openShareSheet", self.app)
        self.assertIn("Capacitor?.Plugins?.Share", self.app)
        # The web path still uses navigator.share.
        self.assertIn("await navigator.share(", self.app)

    def test_no_share_call_site_swallows_failures_silently(self):
        # The v1.1 bug: navigator.share(...).catch(() => {}) hid a hard rejection.
        self.assertNotIn("navigator.share({ title: \"Prem Oracle\", text, url }).catch(() => {})", self.app)
        self.assertNotIn("navigator.share({ title: \"Prem Oracle\", text }).catch(() => {})", self.app)
        # Every share now runs through one helper that distinguishes a user
        # dismissing the sheet from the sheet failing to open at all.
        self.assertIn("shareOrWhatsApp", self.app)
        self.assertIn('error?.name === "AbortError"', self.app)

    def test_shared_links_never_use_the_capacitor_scheme_origin(self):
        # location.origin is premoracle://localhost inside the native shell, which
        # is unshareable and makes navigator.share reject with a TypeError.
        self.assertIn("https://abigwood.github.io/prem-oracle/", self.app)
        self.assertIn("inviteLinkFor", self.app)
        self.assertNotIn("${location.origin}${location.pathname}?league=", self.app)

    def test_native_calendar_link_targets_the_worker_ics_endpoint(self):
        self.assertIn("calendarLink", self.app)
        self.assertIn("/ics/", self.app)
        # `download` is a web-only attribute; WKWebView drops it.
        self.assertIn("calendar.download ?", self.app)

    def test_worker_serves_text_calendar(self):
        self.assertIn('path.startsWith("/ics/")', self.worker)
        self.assertIn("fixtureIcs", self.worker)
        self.assertIn('"content-type": "text/calendar; charset=utf-8"', self.worker)
        self.assertIn("buildFixtureIcs", self.logic)
        self.assertIn("parsePickParam", self.logic)


class SmartInviteLinkTests(unittest.TestCase):
    """v1.6.4: the join link on a share card opens the app for mates who have
    it, and the App Store for mates who do not."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.entitlements = (ROOT / "ios/App/App/App.entitlements").read_text()
        cls.pbxproj = (ROOT / "ios/App/App.xcodeproj/project.pbxproj").read_text()

    TEAM_ID = "Y98F87NK7D"
    BUNDLE_ID = "com.abigwood.premoracle"

    def test_the_app_claims_the_domain_its_links_are_built_from(self):
        # WEB_BASE is where every shared link points, so it is the domain the
        # entitlement has to claim — anything else deep-links nowhere.
        self.assertIn('const WEB_BASE = "https://abigwood.github.io/prem-oracle/";', self.app)
        self.assertIn("com.apple.developer.associated-domains", self.entitlements)
        self.assertIn("applinks:abigwood.github.io", self.entitlements)
        # The capability only ships if the target actually signs with the file.
        self.assertIn("CODE_SIGN_ENTITLEMENTS = App/App.entitlements;", self.pbxproj)
        self.assertIn(f"DEVELOPMENT_TEAM = {self.TEAM_ID};", self.pbxproj)

    def test_the_worker_serves_the_site_association_file(self):
        # GitHub Pages cannot serve /.well-known at the domain root, so the
        # worker answers for it — as JSON, which is what Apple fetches.
        self.assertIn('path === "/.well-known/apple-app-site-association"', self.worker)
        self.assertIn('path === "/apple-app-site-association"', self.worker)
        aasa = self.worker[self.worker.index("const appleAppSiteAssociation = () =>"):]
        aasa = aasa[:aasa.index("\nconst kvGet")]
        self.assertIn(f'appID: "{self.TEAM_ID}.{self.BUNDLE_ID}"', aasa)
        self.assertIn('paths: ["/prem-oracle/*", "/prem-oracle/"]', aasa)
        self.assertIn('"content-type": "application/json"', aasa)

    def test_an_invite_link_carries_the_code_as_a_query(self):
        fn = self.app[self.app.index("function inviteLinkFor(code)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("?league=${code}", fn)
        # Natively it must be the public site, which universal-links back in.
        self.assertIn("isNativeApp() ? WEB_BASE", fn)

    def test_an_incoming_link_opens_the_join_flow(self):
        self.assertIn("function setupNativeUniversalLinks()", self.app)
        fn = self.app[self.app.index("async function setupNativeUniversalLinks()"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn('app.addListener("appUrlOpen"', fn)
        self.assertIn("app.getLaunchUrl?.()", fn, "a cold launch has no event, only a launch URL")
        # v1.9 §1: both paths go through the one router, which Slice 2's
        # alert taps reuse.
        self.assertIn("followIncomingLink(data?.url", fn)
        self.assertIn("followIncomingLink(launch.url, { launch: true })", fn)
        parse = self.app[self.app.index("function leagueCodeFromUrl(url)"):]
        parse = parse[:parse.index("\n}")]
        self.assertIn('searchParams.get("league")', parse)
        self.assertIn("toUpperCase()", parse)
        # The web build reads the same code off its own launch URL.
        self.assertIn('new URLSearchParams(location.search).get("league")?.toUpperCase()', self.app)

    def test_safari_offers_the_app_to_mates_who_do_not_have_it(self):
        self.assertIn('<meta name="apple-itunes-app" content="app-id=6790803359">', self.html)

    def test_the_share_card_footer_is_the_join_link(self):
        footer = self.app[self.app.index("function drawCardFooter(ctx, y, model)"):]
        footer = footer[:footer.index("\n}")]
        self.assertIn("Join league ${model.code}", footer)
        self.assertIn("${model.link}", footer)
        for model in ("function weeklyCardModel(state, round)", "function seasonCardModel(state)"):
            fn = self.app[self.app.index(model):]
            fn = fn[:fn.index("\n}")]
            self.assertIn("link: inviteLinkFor(state.code)", fn)


class ClubColourTests(unittest.TestCase):
    """v1.1.1: approved badge colour refinements. TEAM_MARKERS is the single
    source for crests, the forecast strip and anywhere else badges are painted."""

    @classmethod
    def setUpClass(cls):
        app = (ROOT / "app.js").read_text()
        block = app[app.index("const TEAM_MARKERS"):]
        block = block[:block.index("};") + 2]
        cls.markers = {}
        for line in block.splitlines():
            match = re.match(r'\s*"(?P<team>[^"]+)":\s*\{\s*bg:\s*"(?P<bg>#[0-9A-Fa-f]{6})",\s*'
                             r'fg:\s*"(?P<fg>#[0-9A-Fa-f]{6})",\s*border:\s*"(?P<border>#[0-9A-Fa-f]{6})"', line)
            if match:
                cls.markers[match.group("team")] = match.groupdict()

    @staticmethod
    def _luminance(hex_colour):
        def channel(value):
            s = value / 255
            return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4
        r, g, b = (int(hex_colour[i:i + 2], 16) for i in (1, 3, 5))
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)

    @classmethod
    def _contrast(cls, a, b):
        la, lb = cls._luminance(a), cls._luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)

    PREMIER_LEAGUE = {
        "Arsenal", "Aston Villa", "AFC Bournemouth", "Brentford", "Brighton & Hove Albion",
        "Chelsea", "Coventry City", "Crystal Palace", "Everton", "Fulham", "Hull City",
        "Ipswich Town", "Leeds United", "Liverpool", "Manchester City", "Manchester United",
        "Newcastle United", "Nottingham Forest", "Sunderland", "Tottenham Hotspur",
    }

    def test_all_twenty_premier_league_clubs_have_markers(self):
        self.assertTrue(self.PREMIER_LEAGUE <= set(self.markers), self.PREMIER_LEAGUE - set(self.markers))

    def test_all_twenty_four_championship_clubs_have_markers(self):
        clubs = {c for f in json.loads((ROOT / "data/fixtures-elc.json").read_text())["fixtures"]
                 for c in (f["player1"], f["player2"])}
        self.assertEqual(len(clubs), 24)
        self.assertTrue(clubs <= set(self.markers), clubs - set(self.markers))
        # The two competitions between them are the whole marker table.
        self.assertEqual(set(self.markers), self.PREMIER_LEAGUE | clubs)

    def test_approved_colour_refinements(self):
        expected = {
            "Arsenal": ("#E20613", "#9C824A"),            # brighter red, gold rim kept
            "Brighton & Hove Albion": ("#0057B8", "#FFCD00"),
            "AFC Bournemouth": ("#DA291C", "#C8A657"),
            "Manchester United": ("#DA291C", "#FBE122"),
            "Nottingham Forest": ("#DD0000", "#D1D5DB"),
            "Everton": ("#003399", "#D1D5DB"),
            "Newcastle United": ("#241F20", "#D1D5DB"),
        }
        for team, (bg, border) in expected.items():
            self.assertEqual(self.markers[team]["bg"], bg, team)
            self.assertEqual(self.markers[team]["border"], border, team)

    def test_untouched_clubs_keep_their_colours(self):
        # Explicitly excluded from the approved subset.
        self.assertEqual(self.markers["Crystal Palace"], {
            "team": "Crystal Palace", "bg": "#1B458F", "fg": "#FFFFFF", "border": "#C4122E"})
        self.assertEqual(self.markers["Sunderland"], {
            "team": "Sunderland", "bg": "#E30613", "fg": "#FFFFFF", "border": "#111111"})

    def test_no_badge_border_is_pure_white_on_a_white_card(self):
        # White rims made the circles vanish against the white match card.
        for team, marker in self.markers.items():
            self.assertNotEqual(marker["border"].upper(), "#FFFFFF", team)

    def test_badge_text_clears_wcag_aa(self):
        for team, marker in self.markers.items():
            ratio = self._contrast(marker["fg"], marker["bg"])
            self.assertGreaterEqual(round(ratio, 2), 4.5, f"{team}: {ratio:.2f}")

    def test_new_arsenal_red_improves_on_the_old_one(self):
        old = self._contrast("#FFFFFF", "#EF0107")
        new = self._contrast("#FFFFFF", self.markers["Arsenal"]["bg"])
        self.assertGreater(new, old)
        self.assertLess(old, 4.5)          # the old red missed AA
        self.assertGreaterEqual(new, 4.5)  # the new one clears it


class MatchweekTerminologyTests(unittest.TestCase):
    """v1.1.1: users see "Matchweek"; code and data field names stay `matchday`."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()
        cls.builder = (ROOT / "scripts/build_fixtures.py").read_text()
        cls.fixtures = json.loads((ROOT / "data/fixtures.json").read_text())["fixtures"]

    def test_no_user_facing_matchday_wording_remains(self):
        # Targets rendered wording only. Identifiers such as selectedMatchday or
        # byMatchday legitimately contain "Matchday" and are checked separately.
        for name, source in (("app.js", self.app), ("worker/src/logic.js", self.logic)):
            for pattern in (r"Matchday \$\{", r"Matchday \d", r"\d+ matchdays",
                            r"Opening matchday", r"Next matchday", r"Loading matchday",
                            r">MD \$\{"):
                self.assertIsNone(re.search(pattern, source), f"{pattern} still in {name}")

    def test_user_facing_strings_say_matchweek(self):
        for snippet in (
            'countPhrase(rounds, "Matchweeks")',
            'class="tour-badge">Matchweek ',
            "Matchweek ${escapeHTML(period)} is open",
            'title="${escapeHTML(label)}">Weekly \u25be',   # the week is the tooltip; the segment says what it is
            "Share Matchweek ",
            "Loading this week",
            '"Choose a matchweek"',
        ):
            self.assertIn(snippet, self.app, snippet)
        self.assertIn("Matchweek ${match.matchday}", self.logic)

    def test_code_identifiers_and_data_fields_are_unchanged(self):
        # The football-data field name stays `matchday` everywhere.
        for identifier in ("selectedMatchday", "currentMatchday",
                           "nextMatchday", "match.matchday"):
            self.assertIn(identifier, self.app, identifier)
        self.assertTrue(all("matchday" in fixture for fixture in self.fixtures))
        self.assertFalse(any("matchweek" in fixture for fixture in self.fixtures))

    def test_fixture_round_labels_and_builder_agree(self):
        self.assertIn('"round": f"Matchweek {matchday}"', self.builder)
        self.assertNotIn('f"Matchday', self.builder)
        for fixture in self.fixtures:
            self.assertEqual(fixture["round"], f"Matchweek {fixture['matchday']}", fixture["id"])


class KickoffOffsetTests(unittest.TestCase):
    """Kick-off offsets must follow British Summer Time at BOTH boundaries.

    Checking only the October end left the whole April-May run-in stamped an
    hour early, which would have locked picks an hour before kick-off.
    """

    BST_ENDS = "2026-10-25"      # clocks go back
    BST_RESUMES = "2027-03-28"   # clocks go forward

    def offsets(self, path):
        return [(f["date"], f["startAt"][-6:]) for f in json.loads((ROOT / path).read_text())["fixtures"]]

    def assert_bst_correct(self, path):
        for date, offset in self.offsets(path):
            expected = "+01:00" if date < self.BST_ENDS or date >= self.BST_RESUMES else "+00:00"
            self.assertEqual(offset, expected, f"{path} {date}")

    def test_premier_league_offsets_follow_bst(self):
        self.assert_bst_correct("data/fixtures.json")

    def test_championship_offsets_follow_bst(self):
        self.assert_bst_correct("data/fixtures-elc.json")

    def test_bst_resumes_on_28_march_2027(self):
        # The specific regression: the run-in is BST, not GMT.
        runin = [o for d, o in self.offsets("data/fixtures.json") if d >= self.BST_RESUMES]
        self.assertTrue(runin, "expected fixtures after BST resumes")
        self.assertEqual(set(runin), {"+01:00"})
        winter = [o for d, o in self.offsets("data/fixtures.json")
                  if self.BST_ENDS <= d < self.BST_RESUMES]
        self.assertEqual(set(winter), {"+00:00"})

    def test_both_builders_encode_both_boundaries(self):
        for script in ("scripts/build_fixtures.py", "scripts/build_elc_fixtures.py"):
            source = (ROOT / script).read_text()
            self.assertIn(f'BST_ENDS = "{self.BST_ENDS}"', source, script)
            self.assertIn(f'BST_RESUMES = "{self.BST_RESUMES}"', source, script)


class ChampionshipTests(unittest.TestCase):
    """v1.3: the EFL Championship fixture list and its forecast posture."""

    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "data/fixtures-elc.json").read_text())
        cls.fixtures = cls.data["fixtures"]

    def test_full_season_of_46_rounds(self):
        self.assertEqual(self.data["competitionCode"], "ELC")
        self.assertEqual(self.data["competition"], "EFL Championship")
        self.assertEqual(len(self.fixtures), 552)
        self.assertEqual(len({f["id"] for f in self.fixtures}), 552)
        self.assertEqual({f["matchday"] for f in self.fixtures}, set(range(1, 47)))
        for round_number in range(1, 47):
            self.assertEqual(sum(1 for f in self.fixtures if f["matchday"] == round_number), 12)

    def test_fixture_ids_are_elc_namespaced(self):
        self.assertTrue(all(f["id"].startswith("elc-2026-27-") for f in self.fixtures))

    def test_every_club_plays_23_home_and_23_away(self):
        clubs = {c for f in self.fixtures for c in (f["player1"], f["player2"])}
        self.assertEqual(len(clubs), 24)
        for club in clubs:
            self.assertEqual(sum(1 for f in self.fixtures if f["player1"] == club), 23, club)
            self.assertEqual(sum(1 for f in self.fixtures if f["player2"] == club), 23, club)
            self.assertTrue(all(f["venue"] for f in self.fixtures if f["player1"] == club), club)

    def test_no_club_appears_twice_in_a_round(self):
        # The round-grouping rule: fragmentation across Fri-Mon must not merge rounds.
        for round_number in range(1, 47):
            group = [f for f in self.fixtures if f["matchday"] == round_number]
            clubs = [c for f in group for c in (f["player1"], f["player2"])]
            self.assertEqual(len(set(clubs)), 24, f"round {round_number}")

    def test_opening_round_spans_the_efl_opening_weekend(self):
        opener = sorted({f["date"] for f in self.fixtures if f["matchday"] == 1})
        self.assertEqual(opener[0], "2026-08-14")
        self.assertLessEqual(opener[-1], "2026-08-17")

    def test_forecasts_are_absent_until_validated(self):
        # Cross-division Elo seeding does not calibrate for this division, so
        # probabilities are withheld and the app shows "Forecast unavailable".
        self.assertTrue(all(f["probabilities"] is None for f in self.fixtures))
        self.assertIsNone(self.data["modelVersion"])
        self.assertIn("awaiting validation", self.data["forecast"]["status"])
        # Form is real data whatever division it came from, so it still ships.
        self.assertEqual(len(self.data["teams"]), 24)
        self.assertTrue(all(re.fullmatch(r"[WDL]{6}", t["form"]) for t in self.data["teams"].values()))

    def test_forecasts_remain_opt_in_in_the_builder(self):
        source = (ROOT / "scripts/build_elc_intel.mjs").read_text()
        self.assertIn('process.argv.includes("--with-forecasts")', source)


class MigrationVocabularyTests(unittest.TestCase):
    """The migration is copy-and-freeze. There is no such stage as the one this
    class scans for, and the term must not survive anywhere a reader could take
    it as one.

    The banned terms are assembled at runtime rather than written out, so this
    file can scan itself without matching its own assertions.
    """

    BANNED = tuple("dual" + sep + "write" for sep in ("-", " ", "_", ""))

    SCANNED = (
        "worker/src", "worker/test", "scripts", "docs",
        "app.js", "test_app.py", "worker/wrangler.toml",
    )
    SUFFIXES = (".js", ".mjs", ".py", ".md", ".toml", ".json")

    @classmethod
    def files(cls):
        for entry in cls.SCANNED:
            target = ROOT / entry
            if target.is_file():
                yield target
            elif target.is_dir():
                for path in sorted(target.rglob("*")):
                    if path.is_file() and path.suffix in cls.SUFFIXES:
                        yield path

    def test_no_bridge_write_language_survives(self):
        offenders = []
        for path in self.files():
            text = path.read_text(errors="replace").lower()
            for term in self.BANNED:
                if term in text:
                    offenders.append(f"{path.relative_to(ROOT)}: {term}")
        self.assertEqual(offenders, [], f"banned migration term remains: {offenders}")

    def test_the_stage_is_named_for_what_it_proves(self):
        migration = (ROOT / "worker/src/migration.js").read_text()
        self.assertIn('"scoped-write-proof"', migration)
        # It is a read-only evidence gate over the write plan.
        self.assertIn('"scoped-write-proof": (env) => stageReadOnlyCheck(env, "scoped-write-proof")', migration)
        runbook = (ROOT / "docs/results-split-runbook.md").read_text()
        self.assertIn("mig run scoped-write-proof true", runbook)

    def test_dual_read_survives_because_it_is_real(self):
        # Reads genuinely do union both keys before the freeze; it was only ever
        # the write side that was never paired.
        self.assertIn('"dual-read"', (ROOT / "worker/src/migration.js").read_text())

    def test_runbook_warns_operators_about_the_fixture_cache(self):
        runbook = (ROOT / "docs/results-split-runbook.md").read_text()
        self.assertIn("60 seconds", runbook)
        self.assertIn("cache-bust", runbook)
        self.assertIn('curl -sS "$API/fixtures?refresh=1" >/dev/null', runbook)
        # The warning belongs before the first stage command, not buried at the end.
        self.assertLess(runbook.index("Operational note"), runbook.index("## Step 0"))


class CompetitionAppTests(unittest.TestCase):
    """v1.3: the app side of the competition foundation."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()

    def test_championship_is_gated_by_a_single_flag(self):
        # Live as of v1.3. The gate itself must stay — it is how the Champions
        # League will ship dormant — but the Championship is now on.
        self.assertIn("const FEATURES = { elc: true };", self.app)
        self.assertIn('code === "ELC" && FEATURES.elc', self.app)
        self.assertIn("function availableCompetitions()", self.app.replace("const availableCompetitions = ()", "function availableCompetitions()"))

    def test_competitions_are_checkboxes_not_an_either_or(self):
        # v1.8 §2: the checkboxes live on step 1 (details), unchanged in kind.
        self.assertIn("function wizardStepDetails()", self.app)
        self.assertIn('name="competitions"', self.app)
        self.assertIn("data-wizard-competition", self.app)
        self.assertIn('role="group"', self.app)
        self.assertNotIn('type="radio" name="competition"', self.app)
        # Scoped to the details step: competitions are never a one-of-N choice.
        step = self.app[self.app.index("function wizardStepDetails()"):]
        step = step[:step.index("function wizardStepConfirm()")]
        self.assertNotIn('role="radiogroup"', step)
        self.assertIn('type="checkbox"', step)
        self.assertIn(".competition-choice", self.css)
        # Premier League is still the default, and at least one is required.
        self.assertIn('const DEFAULT_COMPETITION = "PL";', self.app)
        # v1.5: the wizard holds the selection in state rather than in a FormData
        # snapshot, so it survives stepping back and forth.
        self.assertIn("wizard.competitions = competition.checked", self.app)
        self.assertIn('return "Choose at least one competition";', self.app)

    def test_season_length_is_never_hardcoded(self):
        # A mixed league has no single season length — it runs on calendar weeks.
        self.assertIn("const seasonRounds = () => (isMixedActive() ? null : competitionMeta(activeCompetition()).rounds);", self.app)
        self.assertIn("rounds: 38", self.app)
        self.assertIn("rounds: 46", self.app)
        self.assertNotIn("of 38", self.app)

    def test_the_app_loads_every_selected_competition(self):
        # The URL is versioned by the feed's revision now, not the clock, so
        # every layer of cache can actually hold it.
        # v1.10 Option B: the feed request also names the app's version.
        self.assertIn("const query = [`competition=${code}`, \"wx=1\", `appVersion=${APP_VERSION}`];", self.app)
        self.assertIn('query.push(`rev=${encodeURIComponent(revision)}`)', self.app)
        self.assertIn("competitionMeta(code).data", self.app)
        self.assertIn('data: "data/fixtures-elc.json"', self.app)
        # One request per selected competition, merged into one fixture list.
        self.assertIn("competitions.map((code) => loadOneCompetition(code, refresh))", self.app)
        self.assertIn("if (rememberCompetition(leagueState.competitions || leagueState.competition)) await loadFixtures();", self.app)

    def test_mixed_leagues_run_on_their_own_week_window(self):
        self.assertIn("function windowKeyFor(value)", self.app)
        self.assertIn("const periodLabel = (period) =>", self.app)
        self.assertIn("export function windowKeyFor(value)", (ROOT / "worker/src/competitions.js").read_text())
        self.assertIn('const period = String(body.period ?? body.matchweek ?? "").trim();', self.worker)
        # The app sends the period, not a matchweek number.
        self.assertIn('await api("/league/slate", { uid: uid(), code: activeLeague, period, mode, fixtureIds, action: "publish" })', self.app)

    def test_competition_identity_is_visible_in_header_and_shares(self):
        self.assertIn("function leagueCompetitionNames(state)", self.app)
        # 1.12.3 (Adam): shares are the picture only — no caption. The card itself
        # names the competition, and a mixed league still names its window.
        self.assertNotIn("function weeklyCardCaption(", self.app)
        self.assertNotIn("function leagueTableShareText(", self.app)
        self.assertIn("periodLabel(round.period)", self.app)

    def test_matchweek_share_leads_with_the_champion_not_a_rostrum(self):
        # The shared matchweek still knows the same three names, in the same
        # order, as the banner on the League tab — the model is unchanged.
        model = self.app[self.app.index("function weeklyCardModel(state, round)"):]
        model = model[:model.index("\n}")]
        self.assertIn('["gold", "silver", "bronze"]', model)
        self.assertIn("round.podium || []", model)
        # v1.7 readability ruling: the EXPORT carries the hero and the whole
        # table, and no rostrum — the block that used to squeeze the standings
        # into eleven pixels. The on-screen podium is untouched.
        card = self.app[self.app.index("function drawWeeklyPage(model, hero, m, page)"):]
        card = card[:card.index("\n}")]
        self.assertLess(card.index("drawCardHero"), card.index("drawCardTableHead"))
        self.assertNotIn("drawCardPodium", card)
        self.assertNotIn("drawCardPodium", self.app)
        self.assertNotIn("CARD_PODIUM", self.app)
        # The medals still mark the three that matter, in the standings.
        self.assertIn("PLACE_EMOJI[row.place]", card)
        # And the screen keeps its rostrum.
        self.assertIn('class="podium-block"', self.app)

    def test_per_competition_notification_preferences(self):
        # v1.10 P1: the same mute, as one row inside Profile → Alerts.
        self.assertIn('id="alertCompetitions"', self.html)
        self.assertNotIn('id="notificationPrefs"', self.html)
        self.assertIn("function renderNotificationPrefs()", self.app)
        self.assertIn("data-notif-competition", self.app)
        self.assertIn('await api("/notification-prefs", { uid: uid(), mute: mutedCompetitions });', self.app)
        self.assertIn(".notif-row", self.css)
        # Only worth showing once there is more than one competition.
        self.assertIn("codes.length < 2", self.app)
        # Server side honours it and re-registering a device does not un-mute.
        self.assertIn("const mutes = (record, competition) =>", self.worker)
        self.assertIn("const kept = preferenceFields(existing);", self.worker)
        self.assertIn("const out = { mute: Array.isArray(record?.mute) ? record.mute : [] };", self.worker)

    def test_worker_exposes_competition_endpoints(self):
        for route in ('path === "/notification-prefs"', 'path === "/admin/migration"'):
            self.assertIn(route, self.worker)
        self.assertIn('FIXTURES_URL_ELC', (ROOT / "worker/wrangler.toml").read_text())


class CustomMixTests(unittest.TestCase):
    """v1.2: the host-curated slate, from the creation toggle to the picker."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()

    def test_fixture_count_is_one_validation_path(self):
        # v1.5 §9 supersedes the on/off toggle: the count is always on the
        # wizard's third step, 1 to 20, default 6, floor 1.
        self.assertIn("const MIN_FIXTURE_COUNT = 1;", self.app)
        self.assertIn("const MAX_FIXTURE_COUNT = 20;", self.app)
        self.assertIn("const DEFAULT_FIXTURE_COUNT = 6;", self.app)
        self.assertIn('name="fixtureLimit"', self.app)
        self.assertIn("data-count-step", self.app)
        self.assertIn(".count-stepper", self.css)
        # No stale floor of three, and no on/off toggle, survives anywhere.
        self.assertNotIn("MIN_FIXTURE_LIMIT", self.app)
        self.assertNotIn("data-limit-toggle", self.app)
        self.assertNotIn("MIN_FIXTURE_LIMIT", (ROOT / "worker/src/competitions.js").read_text())
        # The same one path on the worker.
        worker_comp = (ROOT / "worker/src/competitions.js").read_text()
        self.assertIn("export const MIN_FIXTURE_COUNT = 1;", worker_comp)
        self.assertIn("export const MAX_FIXTURE_COUNT = 20;", worker_comp)
        self.assertIn("export const DEFAULT_FIXTURE_COUNT = 6;", worker_comp)
        # "All" is a stored intent on the worker too, never inferred.
        self.assertIn("FIXTURE_MODES.includes(requestedMode)", self.worker)

    def test_my_picks_shows_its_share_control_from_publication(self):
        # Adam's build-25 ruling 2: once the host has published, the control is
        # on My Picks whether or not this device has ever opened League.
        state = self.app[self.app.index("function shareCardState(surface = shareSurface())"):]
        state = state[:state.index("\n}")]
        self.assertIn('if (normaliseView(currentView) === "picks" && matchweekSlate()) {', state)
        self.assertIn("return { ready: false, loading: true,", state)
        # Visible while loading, and honestly disabled.
        button = self.app[self.app.index("function shareIconButton(state, surface = shareSurface())"):]
        button = button[:button.index("\n}")]
        self.assertIn("if (share.hidden || (!share.ready && !share.loading)) return \"\";", button)
        self.assertIn("const busy = !share.ready;", button)
        self.assertIn('busy ? \' disabled aria-disabled="true" aria-busy="true"\' : ""', button)

    def test_my_picks_makes_at_most_one_coalesced_round_read(self):
        fn = self.app[self.app.index("function ensurePicksRound()"):]
        fn = fn[:fn.index("\n}\n")]
        # What this device already holds paints at once...
        self.assertIn("if (held) picksRound = held;", fn)
        # ...and is revalidated anyway. A cache captured before kick-off is a
        # valid round with no mates' picks in it, and the horizon after
        # kick-off is Infinity, so nothing else would ever refresh it.
        self.assertNotIn("if (held) {", fn)
        # An entry that finds a read already running joins it.
        self.assertIn("const flying = picksRoundFlights.get(key);", fn)
        self.assertIn("if (flying) return flying;", fn)
        self.assertIn("picksRoundFlights.set(key, flight);", fn)
        # A response for a league or week we have left is cached and dropped.
        self.assertIn('if (code !== activeLeague || String(period) !== String(picksPeriod())) return;', fn)
        # The paint never waits for it.
        nav = self.app[self.app.index("async function navigateToView(requested)"):]
        nav = nav[:nav.index("\n}\n")]
        self.assertIn("ensurePicksRound();", nav)
        self.assertNotIn("await ensurePicksRound", nav)
        # And a league change drops it at once.
        self.assertIn("forgetPicksRound();", self.app[self.app.index("function forgetRevealState()"):])

    def test_the_weekly_hero_gives_the_table_the_room_it_needs(self):
        # Adam's build-25 correction 1: eleven members fit one weekly square,
        # because the hero is a calculation rather than a fixed 220px.
        fn = self.app[self.app.index("function weeklyCardGeometry(rows)"):]
        fn = fn[:fn.index("\n}\n")]
        self.assertIn("CARD_H_PX - fixed - count * CARD_MIN_ROW", fn)
        self.assertIn("Math.max(CARD_HERO_MIN,", fn)
        self.assertIn("Math.min(CARD_HERO_H,", fn)
        self.assertIn("cardRowMetrics(rows, { chrome: fixed + hero, base: CARD_ROW_H })", fn)
        # A calculation, not a cutoff at some member count.
        for cutoff in ("11", "eleven", "== 11", "> 10"):
            self.assertNotIn(cutoff, fn, cutoff)
        self.assertIn("const CARD_HERO_MIN = 150;", self.app)
        # And the hero draws itself at whatever height it is given.
        hero = self.app[self.app.index("function drawCardHero(ctx, y, model, height = CARD_HERO_H)"):]
        hero = hero[:hero.index("\n}")]
        self.assertIn("const at = (share) => y + Math.round(height * share);", hero)
        self.assertIn("const scale = height / CARD_HERO_H;", hero)

    def test_a_weekly_row_has_one_continuous_divider(self):
        # Adam's build-25 correction 2: one straight line, the full width of
        # the table, drawn once from the row rather than per column.
        rule = self.app[self.app.index("function drawCardRowRule(ctx, y)"):]
        rule = rule[:rule.index("\n}")]
        self.assertIn("ctx.fillStyle = CARD.line;", rule)
        self.assertIn("ctx.fillRect(CARD_PAD, Math.round(y), CARD_W - CARD_PAD * 2, CARD_RULE_H);", rule)
        self.assertEqual(rule.count("fillRect"), 1)
        self.assertIn("const CARD_RULE_H = 2;", self.app)
        draw = self.app[self.app.index("function drawWeeklyPage(model, hero, m, page)"):]
        draw = draw[:draw.index("\n}\n")]
        self.assertIn("if (index < rows.length - 1) drawCardRowRule(ctx, rowTop + m.rowH - CARD_RULE_H);", draw)
        # The weekly row no longer uses the rounded plate whose edge curved.
        self.assertNotIn("drawCardRowPlate", draw)
        # The season card still does, unchanged.
        season = self.app[self.app.index("function drawSeasonPage(model, m, page)"):]
        season = season[:season.index("\n}\n")]
        self.assertIn("drawCardRowPlate(ctx, rowTop, m.rowH, index, null)", season)
        self.assertNotIn("drawCardRowRule", season)

    def test_no_exported_table_uses_columns(self):
        # Adam's build-25 ruling 1: one linear vertical list, weekly as well as
        # season, paged when the members will not fit one readable square.
        for name in ("function drawWeeklyPage(model, hero, m, page)", "function drawSeasonPage(model, m, page)"):
            fn = self.app[self.app.index(name):]
            fn = fn[:fn.index("\n}\n")]
            self.assertIn("cardPageRows(model.rows, page, m)", fn)
            self.assertIn("cardPageLabel(page, m.pages)", fn)
            for banned in ("cardColumnBox", "cardColumnCols", "cardSlot", "m.columns", "perColumn"):
                self.assertNotIn(banned, fn, f"{name} reaches {banned}")
        self.assertIn("const cardPageLabel = (page, pages) =>", self.app)
        self.assertIn("Page ${page + 1} of ${pages}", self.app)

    def test_my_picks_expands_to_the_same_card_next_builds(self):
        # Adam's v1.7 correction: the editable disclosure was a bare stepper,
        # which is a truncated version of a card that already exists. There is
        # one card renderer and My Picks calls it.
        # Build 41 \u00b7 3 (2 Dec 2026) replaces that card on My Picks with one
        # pick screen; the Next card itself is unchanged and still one renderer.
        self.assertEqual(self.app.count("function matchCard("), 1)
        body = self.app[self.app.index("function pickRowBody(match, editable)"):]
        body = body[:body.index("\n}")]
        self.assertIn("if (editable) return pickDetailD(match);", body)
        self.assertEqual(self.app.count("function pickDetailD("), 1)
        detail = self.app[self.app.index("function pickDetailD(match)"):]
        detail = detail[:detail.index("\n}")]
        # The privacy boundary holds: the pick screen never reaches the mates' picks.
        for banned in ("fixtureRevealSection", "pickRevealSection", "matesCardBody"):
            self.assertNotIn(banned, detail, banned)
        # v1.8.1: past the lock, a result-first fixture opens the read-only
        # result card above the mates; anything else opens the mates alone.
        self.assertIn("if (isSettledCard(match)) return `${resultCard(match, null, { social: false })}${fixtureRevealSection(match)}`;", body)
        self.assertIn("return fixtureRevealSection(match);", body)
        # social:false is the privacy boundary, not a presentation difference:
        # an editable fixture has not locked, so nobody else's pick is on it.
        card = self.app[self.app.index("function matchCard(match, { resultFirst = false, reveal = null, social = true } = {})"):]
        card = card[:card.index("\n}")]
        self.assertIn("${!social ? \"\" : reveal ? pickRevealSection(match, reveal) : fixtureRevealSection(match)}", card)
        # Everything the brief lists is in that one card.
        for part in ("matchIntelStrip(match)", "players football-teams", "teamBadge(match.player1)",
                     "matchTime(match)", "probabilityStrip(match)", "formGuide(match)",
                     "pickStatus(match, pick, open)", "scorePicker(match, open)", "resultText(match)"):
            self.assertIn(part, card, part)
        # Venue rides on the intel strip, with no pill when there is none.
        strip = self.app[self.app.index("function matchIntelStrip(match)"):]
        strip = strip[:strip.index("\n}")]
        self.assertIn("${match.venue ? ", strip)
        # And the expansion mounts exactly what a first paint would have.
        expand = self.app[self.app.index("function expandPick(id)"):]
        expand = expand[:expand.index("\n}")]
        self.assertIn("pickRowBody(fixture, pickEditable(fixture))", expand)
        for banned in ("render(", "navigateToView", "api(", "fetch(", "scrollIntoView"):
            self.assertNotIn(banned, expand, banned)
        # Build 44 · 18: an opened card is its own screen, so opening one (and
        # only opening) starts it at the top; nothing else moves the page.
        self.assertEqual(expand.count("scrollTo("), 1)
        self.assertIn("if (wanted) { if (list) list.scrollTop = 0;", expand)
        self.assertIn("scrollTo({ top: 0 })", expand)

    def test_a_selection_tap_updates_in_place_and_never_renders(self):
        # v1.7 UX rider B: the tap used to call render(), which rebuilds
        # #pickerLayer and throws the host back to the top of the week.
        handler = self.app[self.app.index("async function handlePickerClick(event)"):]
        handler = handler[:handler.index("\ndocument.addEventListener")]
        branch = handler[handler.index('closest("[data-picker-fixture]")'):]
        self.assertIn("togglePickerFixture(row.dataset.pickerFixture);", branch)
        self.assertNotIn("render();", branch)
        # The targeted update touches one row, the count and the publish gate.
        toggle = self.app[self.app.index("function togglePickerFixture(id)"):]
        toggle = toggle[:toggle.index("\n}")]
        self.assertIn("markPickerRow(key);", toggle)
        self.assertIn("syncPickerCounter();", toggle)
        self.assertNotIn("render", toggle)
        mark = self.app[self.app.index("function markPickerRow(id)"):]
        mark = mark[:mark.index("\n}")]
        self.assertIn('row.classList.toggle("is-selected", selected);', mark)
        self.assertIn('row.setAttribute("aria-pressed", selected ? "true" : "false");', mark)
        # Nothing in the targeted path rebuilds markup or moves a scroller.
        for name in ("function togglePickerFixture(id)", "function markPickerRow(id)",
                     "function syncPickerCounter()"):
            block = self.app[self.app.index(name):]
            block = block[:block.index("\n}")]
            self.assertNotIn("innerHTML", block, name)
            self.assertNotIn("scroll", block, name)
            self.assertNotIn("replaceChildren", block, name)

    def test_no_six_to_ten_framing_survives(self):
        for source in (self.app, (ROOT / "index.html").read_text()):
            self.assertNotIn("6–10", source)
            self.assertNotIn("6-10 fixtures", source)
        self.assertNotIn("6-10 fixture selection", (ROOT / "worker/src/worker.js").read_text())
        self.assertIn("Name it, choose your competitions, set how the week works", self.app)

    def test_picker_opens_on_the_default_but_the_week_is_the_hosts(self):
        # The configured count is a rule of thumb, not a cap.
        self.assertIn("Select ${bounds.min}–${bounds.max} · ${count} selected", self.app)
        # The bounds check lives in one place now, because the live update and
        # the printed view both read it (v1.7 UX rider B).
        self.assertIn("const pickerReady = (bounds, count) => count >= bounds.min && count <= bounds.max;", self.app)
        self.assertIn("const ready = pickerReady(bounds, count);", self.app)
        self.assertIn("take more or fewer this week if you like", self.app)
        # v1.8.1: the noun agrees with the count ("~1 random fixture/week").
        self.assertIn("~${rule.count} random ${noun(rule.count)}/week", self.app)
        self.assertIn("data-picker-surprise", self.app)
        self.assertIn("Surprise me", self.app)
        self.assertIn("Use all ${list.length} this week", self.app)
        # v1.5: one button, and it publishes.
        self.assertIn("Publish to league", self.app)
        self.assertIn("function pickerBounds(poolSize)", self.app)
        # A short week caps the default rather than blocking, and says so inline.
        self.assertIn("Only ${countPhrase(list.length,", self.app)
        self.assertIn(".picker-note", self.css)

    def test_dice_uses_the_count_the_host_dialled_for_this_week(self):
        handler = self.app[self.app.index("[data-picker-surprise]"):][:520]
        self.assertIn("const dialled = pickerSelection.size || bounds.default;", handler)
        self.assertIn("Math.max(bounds.min, Math.min(dialled, bounds.max))", handler)

    def test_mixed_picker_groups_by_competition_and_chips_the_cards(self):
        self.assertIn("picker-group", self.app)
        self.assertIn(".picker-group", self.css)
        self.assertIn("function competitionChip(match)", self.app)
        self.assertIn(".comp-chip-pl", self.css)
        self.assertIn(".comp-chip-elc", self.css)
        # Chips only where the competition is genuinely ambiguous.
        chip = self.app[self.app.index("function competitionChip(match)"):][:200]
        self.assertIn('if (!isMixedActive()) return "";', chip)

    def test_surprise_me_respects_the_pool_the_count_and_both_competitions(self):
        source = self.app[self.app.index("function surpriseSelection(list, wanted)"):][:1500]
        # One from each represented competition first, then fill at random.
        self.assertIn("for (const [, group] of byCompetition)", source)
        self.assertIn("if (chosen.length >= target) break;", source)
        # Never an error and never a blocked dice when one competition is dark.
        self.assertNotIn("throw", source)
        # Applied as an ordinary selection, so every card stays tappable.
        handler = self.app[self.app.index("[data-picker-surprise]"):][:600]
        self.assertIn("surpriseSelection(pool,", handler)
        self.assertIn('pickerMode = "custom"', handler)

    def test_setting_a_slate_needs_one_confirmation(self):
        # v1.5k: publishing is no longer final — it is final at the first
        # kickoff, and the confirm says so.
        self.assertIn("You can change the games until the first kick-off.", self.app)
        self.assertNotIn("Your league cannot change them after this.", self.app)
        self.assertIn("Publish these ${count} fixtures?", self.app)
        self.assertIn("Update the line-up to ${count}", self.app)
        self.assertIn("data-picker-commit", self.app)
        self.assertIn("picker-confirm-scrim", self.css)
        # Use-all-10 is an explicit full-week record, not a silent absence.
        use_all = self.app[self.app.index('[data-picker-all]'):][:220]
        self.assertIn('pickerMode = "full"', use_all)

    def test_members_get_a_calm_waiting_state_then_fewer_cards(self):
        self.assertIn("Waiting for ${escapeHTML(hostNickname())} to set this week's fixtures", self.app)
        self.assertNotIn("spinner", self.app)
        # v1.7.1: what the viewer still owes is one counted sentence on My
        # Picks rather than a tab of its own, and it is counted over the
        # published slate rather than over today's date.
        counts = self.app[self.app.index("function pickCounts(slots)"):]
        counts = counts[:counts.index("\n}\n")]
        self.assertIn("matchOpen(fixture)", counts)
        self.assertIn("picks[id]", counts)

    def test_host_banner_names_the_period(self):
        # A matchweek for a single competition, "Week N · 18–24 Aug" for a mix —
        # the dates earn their place here because you are choosing fixtures.
        # Build 55: My Picks' host card is the admin's green "Set the games for
        # Week 15 · 8–14 Dec" button, the same as League's.
        self.assertIn("${adminPickButtonD(leagueState, period)}", self.app)
        self.assertIn("isWindowKey(period) ? weekDateRange(period)", self.app)
        self.assertIn("Pick fixtures for ${escapeHTML(periodLabelLong(state.currentPeriod))}", self.app)

    def test_worker_routes_and_storage_key(self):
        for route in ("/league/slate", "/league/custom-mix", "/account/delete"):
            self.assertIn(f'path === "{route}"', self.worker)
        # Slates key on a period: a matchweek number, or a window like w2026-08-10.
        self.assertIn("`custom_slate:${code}:${period}`", self.logic)
        # v1.5k: a published week is amendable until it locks, and frozen after.
        self.assertIn('the first fixture has kicked off — this week\'s line-up is final', self.worker)
        self.assertIn("async function amendSlate(env, league, period,", self.worker)

    def test_fallback_lead_time_is_a_day_not_two_hours(self):
        self.assertIn("const FALLBACK_LEAD_MS = 24 * 60 * 60 * 1000;", self.worker)
        self.assertNotIn("2 * 60 * 60 * 1000", self.worker)


class TrophyTests(unittest.TestCase):
    """v1.2: the weekly podium and the personal Trophy Cabinet."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()

    def test_podium_is_points_only_competition_ranking(self):
        self.assertIn('export const PODIUM_PLACES = ["gold", "silver", "bronze"];', self.logic)
        self.assertIn("const rank = rows.filter((other) => other.pts > row.pts).length + 1;", self.logic)
        # Explicit small-league guard rather than assuming a third player exists.
        self.assertIn("const places = Math.min(PODIUM_PLACES.length, memberCount);", self.logic)
        # Zero suppression, matching the existing winner rule.
        self.assertIn("if (!rows.length || rows[0].pts <= 0) return [];", self.logic)

    def test_cabinet_needs_no_new_stored_state(self):
        self.assertIn("export function computeCabinet(", self.logic)
        # The only new KV key in v1.2 is the slate itself.
        new_keys = re.findall(r"kvPut\(env, `([a-z_]+):", (ROOT / "worker/src/worker.js").read_text())
        self.assertNotIn("cabinet", new_keys)
        self.assertNotIn("podium", new_keys)

    def test_cabinet_shelf_and_week_by_week(self):
        self.assertIn("trophy cabinet", self.app)
        self.assertIn("Week by week", self.app)
        self.assertIn('PLACE_EMOJI = { gold: "🏆", silver: "🥈", bronze: "🥉" }', self.app)
        # An empty ring for a week without an award.
        self.assertIn("cab-award-none", self.app)
        self.assertIn(".cab-award-none", self.css)
        # Slate type, fixture count and points on every row.
        self.assertIn('week.slateType === "custom" ? "Custom Mix" : "Full card"', self.app)
        self.assertIn("countPhrase(week.fixtures,", self.app)
        self.assertIn('countPhrase(week.pts, "pts")', self.app)

    def test_settled_week_keeps_its_podium_without_the_banner(self):
        # v1.8.1 (35): the week card is gone; a settled week keeps the rostrum.
        self.assertIn("function podiumSteps(round)", self.app)
        self.assertIn('return round?.complete ? podiumSteps(round) : "";', self.app)
        self.assertNotIn("function roundBanner(", self.app)
        self.assertNotIn("round-banner", self.app)
        self.assertNotIn("round-banner", self.css)
        # The share button is unchanged.
        self.assertIn("Share Matchweek ", self.app)

    def test_podium_renders_as_a_rostrum_of_steps(self):
        self.assertIn("function podiumStep(place, entries)", self.app)
        self.assertIn('PLACE_NUMBER = { gold: "1", silver: "2", bronze: "3" }', self.app)
        for token in (".podium-steps", ".podium-step-gold", ".podium-step-silver",
                      ".podium-step-bronze", ".podium-block"):
            self.assertIn(token, self.css, token)
        # Winner on the tallest middle step, second to its left, third to its right.
        self.assertIn(".podium-step-gold { order: 2; }", self.css)
        self.assertIn(".podium-step-silver { order: 1; }", self.css)
        self.assertIn(".podium-step-bronze { order: 3; }", self.css)
        self.assertIn(".podium-step-gold .podium-block { height: 52px; background: #F5B800; }", self.css)
        self.assertIn(".podium-step-silver .podium-block { height: 34px; background: #C9CDD4; }", self.css)
        self.assertIn(".podium-step-bronze .podium-block { height: 24px; background: #D9A276; }", self.css)
        self.assertIn("border-radius: 9px 9px 0 0;", self.css)
        # A shared place widens one step rather than inventing a second.
        self.assertIn("podium-step-shared", self.app)
        self.assertIn(".podium-step-shared { min-width: 108px; }", self.css)
        # The old pill strip is gone.
        self.assertNotIn("podium-strip", self.app)
        self.assertNotIn("podium-strip", self.css)
        self.assertNotIn(".podium-place", self.css)

    def test_podium_steps_follow_the_award_rules(self):
        source = self.app[self.app.index("function podiumSteps(round)"):][:700]
        # No podium at all (dead week) still renders nothing.
        self.assertIn("if (!podium.length) return \"\";", source)
        # A place nobody reached has no step, so a two-player league gets two.
        self.assertIn("filter(([, entries]) => entries.length)", source)
        # Steps are emitted gold-first for reading order, placed visually by CSS.
        self.assertIn('["gold", "silver", "bronze"]', source)

    def test_number_and_word_pairs_wrap_as_one_unit(self):
        self.assertIn(".nowrap { white-space: nowrap; }", self.css)
        self.assertIn('function countPhrase(count, word)', self.app)
        # v1.8.1 (35): the "Game N of 38 ·" placement went with the week card.
        for phrase in ('countPhrase(rounds, "Matchweeks")',):
            self.assertIn(phrase, self.app, phrase)
        # The separator rides inside the wrapper, so a line never opens with "·".
        self.assertNotIn("of 38</span> ·", self.app)
        self.assertNotIn("of 38", self.app)


class WeeklyLoopTests(unittest.TestCase):
    """v1.5: the creation wizard, the weekly publish cycle and launch behaviour."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()
        cls.competitions = (ROOT / "worker/src/competitions.js").read_text()

    # --- 1. the wizard ----------------------------------------------------

    def test_the_league_screen_offers_one_card_and_one_button(self):
        self.assertIn("function createLeagueCard()", self.app)
        self.assertIn(">Get started</button>", self.app)
        self.assertIn("data-wizard-open", self.app)
        self.assertIn("<h3>Join a league</h3>", self.app)
        # "Start a competition" is retired everywhere.
        for source in (self.app, self.html, self.css):
            self.assertNotIn("Start a competition", source)

    def test_the_wizard_is_two_input_steps(self):
        # v1.8 §2: two input steps (details, confirm) then the share outcome.
        self.assertIn('const WIZARD_STEPS = ["details", "confirm", "share"];', self.app)
        self.assertIn('const WIZARD_INPUT_STEPS = ["details", "confirm"];', self.app)
        for step in ("wizardStepDetails", "wizardStepConfirm", "wizardStepShare"):
            self.assertIn(f"function {step}()", self.app, step)
        self.assertIn("<h3>Name your league</h3>", self.app)
        self.assertIn("<h3>Confirm your league</h3>", self.app)
        self.assertIn("<h3>Share your code</h3>", self.app)
        self.assertIn("Step 1 of 2", self.app)
        self.assertIn("Step 2 of 2", self.app)
        # The old 4-step shape is gone.
        for gone in ("wizardStepName", "wizardStepCompetitions", "wizardStepCount", "Step 1 of 4"):
            self.assertNotIn(gone, self.app, gone)
        self.assertIn(".wizard-progress", self.css)

    def test_the_competition_step_uses_the_green_selected_state(self):
        # v1.4.1: pale purple -> pale green, the same family as the rule cards.
        self.assertIn(
            ".competition-option input:checked + span { border-color: var(--green); color: var(--green-2); background: #eaf7f1; }",
            self.css)
        self.assertNotIn(".competition-option input:checked + span { border-color: var(--purple)", self.css)
        self.assertIn("competition-option${wizard.competitions.includes(code)", self.app)

    def test_the_green_selected_state_clears_wcag_aa(self):
        def luminance(value):
            channels = [int(value.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
            channels = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
            return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]

        def contrast(a, b):
            first, second = sorted((luminance(a), luminance(b)), reverse=True)
            return (first + 0.05) / (second + 0.05)

        # Chip label on the selected fill, and the border against the card.
        self.assertGreaterEqual(round(contrast("#064d41", "#eaf7f1"), 2), 4.5)
        self.assertGreaterEqual(round(contrast("#0a7f58", "#ffffff"), 2), 3.0)

    def test_confirm_step_puts_the_count_under_advanced(self):
        # v1.8 §2: the confirm step shows the standard format; the fixture count
        # is an Advanced setting, and Create lives here. The rule list is gone.
        step = self.app[self.app.index("function wizardStepConfirm()"):]
        step = step[:step.index("function wizardStepShare()")]
        self.assertIn("data-count-step", step)
        self.assertIn("Advanced settings", step)
        self.assertIn("format-summary", step)             # the standard-format summary
        self.assertIn("You pick the fixtures yourself, every week", step)
        self.assertIn('"Create league"}</button>', step)
        # Standard format is shown before Advanced; the count sits under Advanced.
        self.assertLess(step.index("format-summary"), step.index("wizard-advanced"))
        self.assertLess(step.index("wizard-advanced"), step.index("data-count-step"))
        self.assertLess(step.index("data-fixture-count"), step.index("wizard-actions"))
        # No rule choice survives anywhere: no markup, no model, no styles.
        for gone in ("data-wizard-rule", "ruleOptions", "wizardOptionSelected",
                     "WEEKLY_RULE_LABEL", "wizard.method", "wizard.scope",
                     "I'll pick each week", "Random weekly", "App picks"):
            self.assertNotIn(gone, self.app, gone)
        for gone in (".rule-option", ".rule-choice"):
            self.assertNotIn(gone, self.css, gone)

    def test_every_new_league_is_manual_first(self):
        rule = self.app[self.app.index("function wizardRule()"):]
        rule = rule[:rule.index("function wizardProgress()")]
        self.assertIn('method: "manual"', rule)
        self.assertIn('wizard.competitions.length > 1 ? "mixed" : wizard.competitions[0]', rule)
        self.assertIn("count: wizard.count", rule)
        # The legacy mirror is always the limited shape now.
        self.assertIn('fixtureMode: "limited",', self.app)
        # The other methods stay valid server-side for leagues that carry one.
        self.assertIn('export const WEEKLY_METHODS = ["manual", "allEligible", "allCompetition", "random"];',
                      self.competitions)

    def test_the_scope_is_explicit_and_never_inferred(self):
        rule = self.app[self.app.index("function wizardRule()"):]
        rule = rule[:rule.index("function wizardProgress()")]
        self.assertIn("competitionScope", rule)
        # And the same shape is still enforced server-side.
        self.assertIn("export function validateWeeklyRule(input, competitions)", self.competitions)
        self.assertIn('return { error: "allCompetition needs a single competition scope" };', self.competitions)
        self.assertIn('"allEligible covers every competition the league plays"', self.competitions)

    def test_the_host_can_edit_the_weekly_count_after_creation(self):
        # The set-and-forget UI is reduced to this: the one setting that is left.
        self.assertIn("function weeklyCountControl(state)", self.app)
        self.assertIn("data-league-count-step", self.app)
        self.assertIn("async function changeWeeklyCount(delta)", self.app)
        self.assertIn(".league-count", self.css)
        saver = self.app[self.app.index("async function changeWeeklyCount(delta)"):]
        saver = saver[:saver.index("// Wizard input is read")]
        # Host-only, clamped to the one validation path, and the stored method
        # and scope ride along untouched.
        self.assertIn("state.owner !== uid()", saver)
        self.assertIn("Math.max(MIN_FIXTURE_COUNT, Math.min(MAX_FIXTURE_COUNT", saver)
        self.assertIn('method: state.weeklyRule?.method || "manual"', saver)
        self.assertIn('await api("/league/weekly-rule"', saver)
        # A failed save puts the old value back rather than lying.
        self.assertIn("leagueState = state;", saver)
        # And a league whose count governs nothing is not offered a stepper.
        control = self.app[self.app.index("function weeklyCountControl(state)"):]
        control = control[:control.index("function leagueView()")]
        self.assertIn('if (method === "allEligible" || method === "allCompetition") return "";', control)

    def test_details_step_names_the_competition_choice(self):
        # v1.8 §2: competition selection lives on step 1 (details).
        self.assertIn("Which competition your league draws fixtures from.", self.app)
        self.assertNotIn("Select everything your league should draw fixtures from.", self.app)

    def test_a_one_fixture_week_soft_confirms(self):
        self.assertIn("Short week — just one fixture to call!", self.app)
        self.assertIn("data-wizard-confirm-single", self.app)
        self.assertIn(".wizard-confirm", self.css)
        # It is a confirmation, not a block: the count itself is legal.
        self.assertIn("const MIN_FIXTURE_COUNT = 1;", self.app)

    def test_legacy_leagues_normalise_to_manual_with_no_write_back(self):
        rule = self.competitions[self.competitions.index("export function leagueWeeklyRule(league)"):]
        rule = rule[:rule.index("/** True when the rule publishes")]
        self.assertIn('method: "manual"', rule)
        self.assertIn("plan.limit ?? DEFAULT_FIXTURE_COUNT", rule)
        self.assertIn('source: "legacy"', rule)
        # A read never writes: no kvPut, no assignment onto the record.
        self.assertNotIn("kvPut", rule)
        self.assertNotIn("league.weeklyRule =", rule)

    # --- 2. periodKey ------------------------------------------------------

    def test_one_period_key_definition_serves_everything(self):
        self.assertIn("export function periodKeyOf(fixture, mixed)", self.competitions)
        self.assertIn("export const periodKeyForLeague = (league)", self.competitions)
        # The worker's own週 helpers all route through it rather than re-deriving.
        self.assertIn("periodKeyForLeague", self.worker)
        self.assertIn("comparePeriods", self.worker)
        # And the app reads a fixture's period through the same abstraction.
        self.assertIn("const period = periodOfFixture(fixture);", self.app)

    def test_the_window_runs_tuesday_to_monday(self):
        self.assertIn("const WEEKDAY_INDEX = { Tue: 0, Wed: 1, Thu: 2, Fri: 3, Sat: 4, Sun: 5, Mon: 6 };", self.competitions)
        self.assertIn("{ Tue: 0, Wed: 1, Thu: 2, Fri: 3, Sat: 4, Sun: 5, Mon: 6 }", self.app)
        self.assertIn("export function periodOpensAt(period)", self.competitions)
        self.assertIn("export function periodClosesAt(period)", self.competitions)
        # No Monday-anchored language survives in either mirror.
        self.assertNotIn("Monday-anchored", self.competitions)
        self.assertNotIn("Monday-to-Sunday", self.competitions)
        self.assertNotIn("Monday-to-Sunday", self.app)

    # --- 3. draft -> publish ----------------------------------------------

    def test_the_slate_lifecycle_is_one_way(self):
        self.assertIn('export const SLATE_STATUSES = ["draft", "published", "locked", "settled"];', self.logic)
        self.assertIn("export const canAdvanceSlate = (slate, next)", self.logic)
        self.assertIn("STATUS_RANK[next] > STATUS_RANK[slateStatus(slate)]", self.logic)
        self.assertIn('if (!["draft", "publish"].includes(action))', self.worker)

    def test_a_legacy_slate_reads_as_published(self):
        status = self.logic[self.logic.index("export const slateStatus = (slate)"):]
        status = status[:status.index("export const isPublishedSlate")]
        self.assertIn('return SLATE_STATUSES.includes(stored) ? stored : "published";', status)
        # Read boundary only — normaliseSlate returns a copy, it does not mutate.
        self.assertIn("export const normaliseSlate = (slate) => (slate ? { ...slate, status: slateStatus(slate) } : null);", self.logic)

    def test_publish_snapshots_everything_the_spec_names(self):
        snap = self.logic[self.logic.index("export function buildSlateSnapshot"):]
        snap = snap[:snap.index("// Deliberately local")]
        for field in ("periodKey", "ruleSource", "competition", "kickoffAt"):
            self.assertIn(field, snap, field)

    def test_a_reschedule_never_swaps_a_published_fixture(self):
        reconcile = self.logic[self.logic.index("export function reconcileSlate"):]
        reconcile = reconcile[:reconcile.index("export function buildReveals")]
        self.assertIn("if (!isPublishedSlate(slate)", reconcile)
        self.assertIn("added: []", reconcile)
        # The replacement path is gone, not merely unreachable.
        self.assertNotIn("candidates", reconcile)
        self.assertNotIn('reason: "replaced"', reconcile)
        self.assertIn("export function refreshSnapshot(snapshot, roundFixtures)", self.logic)

    def test_the_picker_preload_names_what_it_could_not_carry(self):
        self.assertIn("export function preloadSelection(previousIds, pool)", self.logic)
        for reason in ("notInPool", "voided", "postponed"):
            self.assertIn(f'"{reason}"', self.logic, reason)
        self.assertIn("Dropped from your last selection:", self.app)
        self.assertIn(".picker-note-warn", self.css)

    # --- 4. the weekly loop ------------------------------------------------

    def test_the_host_nudge_copy_splits_on_the_league_shape(self):
        remind = self.worker[self.worker.index("async function remindHost"):]
        remind = remind[:remind.index("/**\n * Resolves what a league")]
        # v1.9: the push never names the league on the lock screen.
        self.assertIn('"Set this week\'s fixtures for your league"', remind)
        self.assertNotIn("league.name", remind)
        self.assertIn("`Matchweek ${period} is open — set your fixtures`", remind)
        self.assertIn("isMixedLeague(league)", remind)
        # The same split in the app's own host banner.
        self.assertIn("Set this week's fixtures for ${escapeHTML(leagueState.name)}", self.app)
        self.assertIn("Matchweek ${escapeHTML(period)} is open — set your fixtures", self.app)

    def test_every_weekly_push_is_deduped_on_league_period_and_type(self):
        self.assertIn("async function pushOnce(env, pushType, leagueId, periodKey, uids, body, route = null, type = null)", self.worker)
        self.assertIn("const key = `notified:${pushType}:${leagueId}:${periodKey}`;", self.worker)
        for push_type in ("slate-open", "slate-published", "auto-published"):
            self.assertIn(f'"{push_type}"', self.worker, push_type)

    def test_publishing_is_idempotent_by_construction(self):
        publish = self.worker[self.worker.index("async function publishSlate"):]
        publish = publish[:publish.index("// POST /league/slate")]
        self.assertIn('if (isPublishedSlate(existing)) return { published: false, reason: "alreadyPublished"', publish)
        self.assertIn('canAdvanceSlate(existing, "published")', publish)
        # A random rule deals the same week twice, seeded on league and period.
        self.assertIn("randomSelection(scoped, rule.count, `${league.code}:${period}`)", self.worker)
        self.assertIn("export function randomSelection(pool, count, seed)", self.logic)
        self.assertNotIn("Math.random", self.logic)

    def test_the_fallback_prefers_a_valid_draft_over_any_rule(self):
        fallback = self.worker[self.worker.index("async function applyFallback"):]
        fallback = fallback[:fallback.index("/**\n * Folds a reschedule into a PUBLISHED slate")]
        self.assertIn('if (isPublishedSlate(stored)) return { published: false, reason: "alreadyPublished" };', fallback)
        self.assertIn("if (isDraftSlate(stored))", fallback)
        self.assertIn("validated.fixtureIds.length", fallback)
        self.assertIn('ruleSource: `auto-published:${selection.ruleSource}`', fallback)
        self.assertIn("const FALLBACK_LEAD_MS = 24 * 60 * 60 * 1000;", self.worker)

    def test_set_and_forget_publishes_with_no_admin_step(self):
        self.assertIn("async function autoPublish(env, league, period, pool, weekNo = null)", self.worker)
        self.assertIn("if (isSetAndForget(rule))", self.worker)
        self.assertIn('path === "/league/weekly-rule"', self.worker)
        self.assertIn("async function setWeeklyRule(env, body)", self.worker)

    # --- 5. tabs and launch ------------------------------------------------

    def test_the_week_summary_replaces_the_next_tab(self):
        self.assertIn("function picksDue()", self.app)
        # Next's whole job is one sentence at the top of My Picks now.
        summary = self.app[self.app.index("function pickActionSummary(slots"):]
        summary = summary[:summary.index("\n}\n")]
        self.assertIn("prediction${outstanding === 1", summary)
        self.assertIn("All ${required} prediction", summary)
        self.assertIn("Waiting on your host", summary)
        self.assertNotIn("Today's predictions", self.app)
        self.assertNotIn("Your picks due · ", self.app)

    def test_the_week_on_screen_is_the_one_the_host_published(self):
        # Which week is shown is no longer a browser's open/closed rule: the
        # host publishes one slate and My Picks shows exactly that.
        slate = self.app[self.app.index("function matchweekSlate(state = matchweekLeagueState())"):]
        slate = slate[:slate.index("\n}")]
        self.assertIn("currentSlate", slate)
        view = self.app[self.app.index("function picksView()"):]
        view = view[:view.index("\n}")]
        self.assertIn("matchweekSlots(plan)", view)
        self.assertIn("matchweekEmpty()", view)

    def test_the_launch_decision_tree_has_all_four_branches(self):
        branch = self.app[self.app.index("function launchBranch()"):]
        branch = branch[:branch.index("// True once the viewer has chosen a tab")]
        for name in ("onboarding", "picks", "preseason", "awaiting"):
            self.assertIn(f'"{name}"', branch, name)
        # Every branch lands on My Picks now; the branch decides what it SHOWS.
        self.assertIn('currentView = "picks";', self.app)
        self.assertNotIn('? "picks" : "today"', self.app)
        # A cold install re-evaluates once the league and its period are known,
        # and stops the moment the viewer picks a tab themselves.
        self.assertIn("let launchRouted = false;", self.app)
        self.assertIn("if (launchRouted) return;", self.app)
        self.assertIn("launchRouted = true;   // the viewer is driving now", self.app)
        hydrate = self.app[self.app.index("async function hydrateIdentity()"):]
        hydrate = hydrate[:hydrate.index("async function syncUserPicks")]
        self.assertIn("applyLaunchBranch();", hydrate)

    def test_each_launch_branch_carries_the_copy_the_spec_wrote(self):
        # The "no picks due" card was Next's; My Picks says it in its summary
        # and its own empty state instead.
        self.assertIn("Waiting on your host to publish this week", self.app)
        self.assertIn("No league fixtures selected yet.", self.app)
        # v1.7.1: the preseason state is the league's, not the competition's.
        # It carries no fixtures at all, so there is no proof-of-life row and
        # no calendar copy to check for.
        self.assertIn("The season hasn\u2019t started for this league.", self.app)
        self.assertIn("Picks open when your league\u2019s weekly slate is published.", self.app)
        self.assertIn(">Create a league</button>", self.app)
        self.assertIn(">Join a league</button>", self.app)
        self.assertNotIn("function preseasonRow(match)", self.app)
        self.assertNotIn("proof-of-life", self.app)

    # --- 6. v1.4.1 fixes folded into the release -------------------------

    def test_switching_league_paints_from_cache_before_the_network(self):
        switch = self.app[self.app.index("function setActiveLeague(code, refresh = true)"):]
        switch = switch[:switch.index("function saveLeague(code)")]
        # The cached state is applied and rendered on the same tick as the tap;
        # the refresh is what happens afterwards, not what gates the paint.
        # Season, week and that week's table restored together, before the paint.
        self.assertIn("hydrateCachedLeague();", switch)
        self.assertLess(switch.index("hydrateCachedLeague();"), switch.index("render();"))
        self.assertIn("render();", switch)
        self.assertLess(switch.index("render();"), switch.index("refreshLeague()"))

    def test_the_league_cache_is_memory_plus_localstorage(self):
        self.assertIn('leagueStates: "prem_oracle_league_states",', self.app)
        self.assertIn("let leagueStates = readJSON(STORAGE.leagueStates, {});", self.app)
        self.assertIn("function cacheLeagueState(state)", self.app)
        self.assertIn("localStorage.setItem(STORAGE.leagueStates", self.app)
        # A league that has gone must not linger in the cache.
        self.assertIn("function forgetLeagueState(code)", self.app)
        self.assertIn("leagueCodes.includes(code)", self.app)

    def test_other_leagues_are_prefetched_when_the_league_screen_opens(self):
        self.assertIn("async function prefetchLeagueStates()", self.app)
        self.assertIn("leagueCodes.filter((code) => code !== activeLeague)", self.app)
        opener = self.app[self.app.index("async function navigateToView(requested)"):]
        opener = opener[:opener.index("// Publishes the slate")]
        self.assertIn("prefetchLeagueStates();", opener)

    def test_the_round_request_does_not_gate_the_season_paint(self):
        loader = self.app[self.app.index("async function loadLeagueState(generation = navGeneration, { roundStarted = false } = {})"):]
        loader = loader[:loader.index("async function loadRoundState(generation = navGeneration)")]
        self.assertIn("cacheLeagueState(state);", loader)
        # The season state is painted before the second /state call goes out.
        self.assertIn("await loadRoundState(generation);", loader)
        self.assertLess(loader.index("render();"), loader.index("await loadRoundState(generation);"))

    def test_the_bottom_nav_is_pinned_to_the_safe_area(self):
        nav = self.css[self.css.index(".bottom-nav {"):]
        nav = nav[:nav.index("}")]
        self.assertIn("position: fixed;", nav)
        self.assertNotIn("position: relative;", nav)
        self.assertIn("bottom: 0;", nav)
        self.assertIn("padding-bottom: max(var(--safe-bottom), 6px);", nav)
        # The body cannot scroll, so the keyboard cannot drag the chrome — but it
        # is NOT position:fixed, which would break Full Keyboard Access.
        body = self.css[self.css.index("body {"):]
        body = body[:body.index("}")]
        self.assertIn("overflow: hidden;", body)
        self.assertIn("max-height: 100vh;", body)
        self.assertNotIn("position: fixed;", body)
        # And the scroller reserves the nav's height itself.
        self.assertIn("padding: 18px 0 calc(var(--nav-total-height) + 28px);", self.css)

    def test_the_keyboard_is_dismissed_before_a_re_render(self):
        self.assertIn("function dismissKeyboard()", self.app)
        self.assertIn('if (event.target.matches("[data-join-league], [data-restore]")) dismissKeyboard();', self.app)
        for handler in ("[data-wizard-next]", "[data-wizard-back]", "[data-wizard-cancel]"):
            block = self.app[self.app.index(handler):][:200]
            self.assertIn("dismissKeyboard();", block, handler)

    def test_the_fixture_floor_of_one_is_superseded_everywhere(self):
        # Picker copy, the dice, and the stepper all sit on the same floor.
        self.assertIn("Select ${bounds.min}–${bounds.max}", self.app)
        self.assertIn("const min = Math.min(MIN_FIXTURE_COUNT, poolSize);", self.app)
        self.assertIn("Math.max(MIN_FIXTURE_COUNT, Math.min(MAX_FIXTURE_COUNT, wizard.count + delta))", self.app)
        self.assertIn("const target = Math.max(1, Math.min(wanted || SURPRISE_COUNT, list.length));", self.app)
        # No floor of three, and no 6-10 band, survives in any shipped source.
        for path in ("app.js", "styles.css", "worker/src/worker.js"):
            source = (ROOT / path).read_text()
            self.assertNotIn("MIN_FIXTURE_LIMIT", source, path)
            self.assertNotIn("SLATE_MIN = 6", source, path)
        self.assertIn("export const SLATE_MIN = 1;", (ROOT / "worker/src/logic.js").read_text())
        self.assertIn("export const SLATE_MAX = 20;", (ROOT / "worker/src/logic.js").read_text())

    def test_my_picks_is_never_empty(self):
        # v1.7.1: Next is gone and My Picks owns every launch state, so every
        # path out of it has to return something real.
        view = self.app[self.app.index("function picksView() {"):]
        view = view[:view.index("\n}\n")]
        self.assertIn("if (!leagueCodes.length) return", view)
        self.assertIn('if (launchBranch() === "preseason") {', view)
        self.assertIn("matchweekEmpty()", view)
        self.assertIn("pickActionSummary(slots)", view)
        # And there is no Next tab left to fall back to.
        self.assertNotIn("function todayView", self.app)


class WeekPickerTests(unittest.TestCase):
    """UI polish: the week strip, the season month view, the profile cleanup."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()

    # --- the everyday strip ------------------------------------------------

    def test_the_strip_is_centred_on_the_current_week(self):
        strip = self.app[self.app.index("function weekStrip(selected, attribute, only = null)"):]
        strip = strip[:strip.index("\n}")]
        # The chip the strip should open on is marked so the scroller can find
        # it — the selected week when that is a real choice, else the current
        # one (Adam's v1.7 UX rider A).
        self.assertIn('${String(period) === anchored ? \'data-week-anchor="1"\' : ""}', strip)
        self.assertIn("const anchored = weekAnchorPeriod(periods, selected, current);", strip)
        self.assertIn('aria-current="${isCurrent ? "date" : "false"}"', strip)
        # ...and the scroller centres it without dragging the page with it.
        centre = self.app[self.app.index("function centreWeekStrip(attempts = CENTRE_ATTEMPTS)"):]
        centre = centre[:centre.index("function render(options = {})")]
        self.assertIn('strip.querySelector("[data-week-anchor]")', centre)
        self.assertIn("strip.scrollLeft += (chipBox.left - stripBox.left) - (strip.clientWidth - chipBox.width) / 2;", centre)
        self.assertNotIn("scrollIntoView", centre)
        self.assertIn("centreWeekStrip();", self.app)

    def test_past_weeks_are_faded_and_the_current_one_is_biggest(self):
        strip = self.app[self.app.index("function weekStrip(selected, attribute, only = null)"):]
        strip = strip[:strip.index("\n}")]
        self.assertIn("const past = comparePeriods(period, current) < 0;", strip)
        self.assertIn('past ? " is-past" : ""', strip)
        self.assertIn(".week-chip.is-past { opacity: .45; }", self.css)
        # Filled green and the largest thing on the strip.
        current = self.css[self.css.index(".week-chip.is-current {"):]
        current = current[:current.index("}")]
        self.assertIn("background: var(--green);", current)
        self.assertIn("transform: scale(1.06);", current)
        self.assertIn(".week-chip.is-current b { color: var(--white); font-size: .95rem; }", self.css)
        self.assertIn("overflow-x: auto;", self.css[self.css.index(".week-strip {"):])

    def test_chips_are_week_n_with_a_date_subtitle(self):
        strip = self.app[self.app.index("function weekStrip(selected, attribute, only = null)"):]
        strip = strip[:strip.index("\n}")]
        # Labelled from the period, so a window reads "Week 11" and a matchweek
        # league "Matchweek 11"; the date subtitle is window-only.
        self.assertIn("<b>${escapeHTML(periodLabel(period))}</b>", strip)
        self.assertIn("escapeHTML(weekDateRange(period))", strip)

    def test_the_tuesday_convention_is_stated_once_not_per_chip(self):
        self.assertIn('const WEEK_CONVENTION = `<p class="week-convention">Weeks run Tuesday to Monday.</p>`;', self.app)
        # No chip anywhere carries a weekday prefix any more.
        for surface in ("function weekStrip(selected, attribute, only = null)",):
            block = self.app[self.app.index(surface):]
            block = block[:block.index("\n}\n")]
            self.assertNotIn("windowLabel", block, surface)
        # And the old long-label pickers are gone.
        self.assertNotIn("md-picker-wide", self.app)
        self.assertNotIn("md-picker-wide", self.css)
        self.assertNotIn("escapeHTML(windowLabel(value))", self.app)

    def test_weeks_are_numbered_from_the_leagues_first_and_never_called_rounds(self):
        fn = self.app[self.app.index("function weekNumberFor(period)"):]
        fn = fn[:fn.index("const MONTHS_SHORT")]
        # A map lookup against a prepared index, not a rescan per chip: the
        # old shape rescanned 900 fixtures once per week to draw a 38-week strip.
        self.assertIn("periodIndex().index.get(String(period))", fn)
        self.assertIn("periodIndexCache.source === fixtures", self.app)
        self.assertIn("at + 1", fn)
        # "Round" is reserved for official competition rounds.
        for surface in ("function weekStrip(selected, attribute, only = null)",):
            block = self.app[self.app.index(surface):]
            block = block[:block.index("\n}\n")]
            self.assertNotIn("Round", block, surface)
            self.assertNotIn("round", block.replace("periodsInOrder", ""), surface)

    # --- the season view ---------------------------------------------------

    def test_the_season_view_is_ordered_standings_first(self):
        # Order: season header, trophy cabinet, league table, then the month
        # pills — the table is what people open the Season tab for; the pills
        # are navigation and sit at the bottom.
        # The order is now the order of the progressive stages, which is where
        # it has to be right — each one is inserted as it is built.
        stages = self.app[self.app.index("function seasonStages(state, isOwner)"):]
        stages = stages[:stages.index("\n}")]
        # v1.8.1: the "Season 2026/27" banner is gone; the cabinet leads.
        self.assertNotIn("seasonBanner", stages)
        for earlier, later in (("trophyCabinet", "seasonTableHtml"),
                               ("seasonTableHtml", "leagueRevealsHtml")):
            self.assertLess(stages.index(earlier), stages.index(later), f"{earlier} must precede {later}")

    def test_week_naming_reaches_every_window_surface(self):
        label = self.app[self.app.index("const periodLabel = (period) =>"):]
        label = label[:label.index("/** Chronological order for periods")]
        # Week N primary for a window, matchweek for a single competition.
        self.assertIn("if (!isWindowKey(period)) return `Matchweek ${period}`;", label)
        self.assertIn("return week == null ? windowLabel(period) : `Week ${week}`;", label)
        # The long form adds the range, for the places where dates help.
        self.assertIn("`Week ${week} \u00b7 ${weekDateRange(period)}`", label)
        # Every named surface now goes through one of the two.
        for surface in (
            "Set the games for ${name}${tail}",
            "Pick fixtures for ${escapeHTML(periodLabelLong(state.currentPeriod))}",
            "${escapeHTML(periodLabelLong(pickerPeriod))}",
            "periodLabel(round?.period ?? period)",
            "periodLabel(round.period)",
            # v1.8.1: the season banner's "in progress" line is gone; its
            # week number now rides on the League card's lock line.
            "return periodLabel(period);",
        ):
            self.assertIn(surface, self.app, surface)
        # No surface builds a window name from windowLabel by hand any more.
        for gone in (
            "windowLabel(state.currentPeriod)",
            "windowLabel(round.period)",
            "windowLabel(pickerPeriod)",
        ):
            self.assertNotIn(gone, self.app, gone)

    def test_the_week_is_named_by_its_own_range(self):
        # The day-card browser that carried this is gone; the naming helper it
        # used is still the one every surface goes through.
        self.assertIn("function weekDateRange(period)", self.app)
        self.assertIn("periodLabel(period)", self.app)

    def test_the_convention_is_stated_at_most_once_per_screen(self):
        # Only the two pickers emit it: the const plus one use in each.
        # Two now, not three: the const and the one strip that uses it. The
        # season calendar that carried the third mention has been removed.
        self.assertEqual(self.app.count("WEEK_CONVENTION"), 2)
        # And they never render together — opening the Season tab closes the
        # week picker, so a screen can only ever carry one convention line.
        handler = self.app[self.app.index("const roundTab = event.target.closest"):]
        handler = handler[:handler.index("const roundMd = event.target.closest")]
        # The real close path now, which also voids any pending picker build
        # and corrects aria-expanded — a bare flag left the island populated.
        self.assertIn("closeWeeklyPicker();", handler)

    def test_the_cabinet_never_says_matchweek_null(self):
        # A window league counts its own weeks; it has no matchweek number.
        # This read "Matchweek null" until the cabinet moved up the Season tab.
        row = self.app[self.app.index("function cabinetWeek(week)"):]
        row = row[:row.index("function trophyCabinet(state)")]
        self.assertIn("const weekNumber = weekNumberFor(week.period);", row)
        self.assertIn('`Week ${weekNumber}`', row)
        self.assertNotIn("Matchweek ${week.matchweek}</strong>", row)
        self.assertIn("<strong>${escapeHTML(title)}</strong>", row)

    def test_the_strip_re_anchors_however_it_was_left(self):
        centre = self.app[self.app.index("function centreWeekStrip(attempts = CENTRE_ATTEMPTS)"):]
        centre = centre[:centre.index("function render(options = {})")]
        # Measured against the strip, not the page — offsetLeft was the bug.
        self.assertIn("strip.getBoundingClientRect()", centre)
        self.assertIn("anchor.getBoundingClientRect()", centre)
        self.assertNotIn("offsetLeft", centre)
        # A relative adjustment, so any prior scroll is corrected rather than
        # assumed to be zero.
        self.assertIn("strip.scrollLeft +=", centre)
        # An unlaid-out strip waits for a later paint instead of writing junk.
        # A strip with nothing to anchor to is left alone; one with no width
        # yet waits for the paint that gives it one, rather than giving up —
        # which is the case a dropdown opening for the first time is in.
        self.assertIn("if (!anchor) return;", centre)
        self.assertIn("if (!strip.clientWidth) { unlaid = true; return; }", centre)
        self.assertIn("if (unlaid && attempts > 1) centreWeekStrip(attempts - 1);", centre)
        self.assertIn("const CENTRE_ATTEMPTS = 5;", self.app)
        # And it runs on every paint, which is what makes reopening re-anchor.
        self.assertIn("centreWeekStrip();", self.app)

    def test_season_league_has_no_month_calendar(self):
        # Removed by product decision: 8,185 characters and 3.5 seconds of
        # synchronous build to duplicate navigation the Weekly League dropdown
        # already owns. No data is lost — every week is still reachable there.
        self.assertNotIn("weekSeasonPicker", self.app)
        stages = self.app[self.app.index("function seasonStages(state, isOwner)"):]
        stages = stages[:stages.index("\n}")]
        for gone in ("weekSeasonPicker", "week-month", "monthLabel"):
            self.assertNotIn(gone, stages, gone)
        self.assertIn('["reveals"', stages)

    def test_day_ranges_are_bare_and_date_ranges_name_the_month(self):
        bare = self.app[self.app.index("function weekDayRange(period)"):]
        bare = bare[:bare.index("/** The month a week is filed under: the one it opens in. */")]
        self.assertIn("`${start.getUTCDate()}–${end.getUTCDate()}`", bare)
        # A week straddling into the next month names it: "27–2 Nov".
        self.assertIn("`${range} ${MONTHS_SHORT[end.getUTCMonth()]}`", bare)
        self.assertIn("start.getUTCMonth() === end.getUTCMonth()", bare)
        full = self.app[self.app.index("function weekDateRange(period)"):]
        full = full[:full.index("function weekDayRange(period)")]
        # "18–24 Aug" when it stays in a month, both months when it straddles.
        self.assertIn("${start.getUTCDate()}–${end.getUTCDate()} ${MONTHS_SHORT[start.getUTCMonth()]}", full)
        self.assertIn("MONTHS_SHORT[end.getUTCMonth()]", full)

    def test_the_pickers_trigger_names_the_week_the_same_way(self):
        toggle = self.app[self.app.index("function roundToggle()"):]
        toggle = toggle[:toggle.index("\n}")]
        self.assertIn("const week = weekNumberFor(period);", toggle)
        self.assertIn('const label = week == null ? periodLabel(period) : `Week ${week}`;', toggle)
        # A single-competition league still gets "Matchweek 7 ▾".
        self.assertIn("periodLabel(period)", toggle)

    def test_matchweek_leagues_get_the_strip_without_dates_or_convention(self):
        strip = self.app[self.app.index("function weekStrip(selected, attribute, only = null)"):]
        strip = strip[:strip.index("\n}")]
        # One control, labelled from the period itself.
        self.assertIn("const windows = isWindowKey(periods[0]);", strip)
        self.assertIn("<b>${escapeHTML(periodLabel(period))}</b>", strip)
        # Dates and the convention line are window-only.
        self.assertIn("${windows ? WEEK_CONVENTION : \"\"}", strip)
        self.assertIn("${windows ? `<em>${escapeHTML(weekDateRange(period))}</em>` : \"\"}", strip)
        self.assertIn("week-strip-plain", strip)
        self.assertIn(".week-strip-plain .week-chip { min-width: 0;", self.css)
        # The dropdown builds the strip itself now; matchdayPicker() is gone,
        # so this exercises the live path rather than dead code.
        self.assertNotIn("function matchdayPicker(", self.app)
        opener = self.app[self.app.index("async function toggleWeeklyPicker()"):]
        opener = opener[:opener.index("\n}")]
        self.assertIn('weekStrip(selectedPeriod ?? currentPeriodKey(), "data-round-md")', opener)
        for gone in ("md-picker", "md-cell"):
            self.assertNotIn(gone, self.app, gone)
            self.assertNotIn(gone, self.css, gone)

    # --- the profile -------------------------------------------------------

    def test_the_total_and_to_pick_boxes_are_gone(self):
        picks = self.app[self.app.index("function picksView() {"):]
        picks = picks[:picks.index("\n}\n")]
        # v1.7 Slice B replaced the stat box with the header's own progress
        # line; v1.7.1 replaced that line with the action summary. What must
        # stay gone is what the stat box was.
        self.assertIn('<p class="pick-summary" data-pick-summary>', picks)
        self.assertNotIn("Total fixtures", self.app)
        self.assertNotIn("To pick", self.app)
        self.assertNotIn("fixtures.length - picked.length", self.app)
        self.assertEqual(picks.count('class="stat"'), 0)
        # The lone box does not stretch across the old three columns.
        # The single-stat grid went with the stat box it existed to lay out.
        self.assertNotIn("stats-grid-single", picks)


class AmendBeforeKickoffTests(unittest.TestCase):
    """v1.5k: versioned publish, the amend flow, and the nickname fix."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()

    # --- the amend affordance -------------------------------------------

    def test_a_published_line_up_offers_edit_and_shows_the_lock_moment(self):
        notice = self.app[self.app.index("function slateNotice(period)"):]
        notice = notice[:notice.index("function slateSummary(slate)")]
        # Host only, and only while it is still amendable.
        # "Still amendable" is the effective lock: the flag OR a lock moment
        # already passed (v1.8.1 — a stale `locked: false` must not offer edits).
        self.assertIn("const canEdit = isLeagueHost() && !slateLocked(published);", notice)
        self.assertIn(">Edit line-up</button>", notice)
        self.assertIn("data-amend=", notice)
        # Both sides see the deadline: lockLine is rendered for everyone,
        # the button only for the host.
        self.assertIn("${lockLine(published)}", notice)

    def test_the_lock_moment_is_a_concrete_time(self):
        fn = self.app[self.app.index("function lockTimeLabel(slate)"):]
        fn = fn[:fn.index("function lockLine(slate, { period = null, status = null } = {})")]
        self.assertIn("slate?.lockAt", fn)
        self.assertIn('timeZone: "Europe/London"', fn)
        self.assertIn('weekday: "short"', fn)
        line = self.app[self.app.index("function lockLine(slate, { period = null, status = null } = {})"):]
        line = line[:line.index("function slateNotice(period)")]
        self.assertIn("Locks ${escapeHTML(when)}", line)
        self.assertIn("Line-up locked — the first fixture has kicked off.", line)
        # v1.8.1: the League card's line names its week and says "at".
        self.assertIn("if (period != null) return cardLockLine(slate, period, status);", line)
        # v1.8.1 (35): built from parts, so no engine's own joiner leaks in.
        self.assertIn("formatToParts", fn)
        self.assertIn("${part.weekday} ${part.day} ${part.month} at ${part.hour}:${part.minute}", fn)
        self.assertIn('${week ? `${escapeHTML(week)} · locks` : "Locks"} ${escapeHTML(when)}', line)
        self.assertIn(".lock-line", self.css)

    def test_the_picker_knows_it_is_amending(self):
        self.assertIn("let pickerAmending = false;", self.app)
        self.assertIn("function openFixturePicker(period, amending = false)", self.app)
        self.assertIn('openFixturePicker(open.dataset.openPicker, open.hasAttribute("data-amend"))', self.app)
        self.assertIn('<h2>${pickerAmending ? "Edit line-up" : "Pick your fixtures"}</h2>', self.app)
        self.assertIn('${pickerAmending ? "Update line-up" : "Publish to league"}', self.app)
        # Abandoning an amendment must not overwrite the published line-up
        # with a draft.
        saver = self.app[self.app.index("async function saveSlateDraft()"):]
        saver = saver[:saver.index("async function handleWizardClick")]
        self.assertIn("if (pickerAmending) return;", saver)

    def test_the_confirm_says_amendable_until_kickoff(self):
        self.assertIn("You can change the games until the first kick-off.", self.app)
        self.assertNotIn("Your league cannot change them after this.", self.app)

    # --- the version chain ------------------------------------------------

    def test_publishing_appends_and_never_rewrites(self):
        fn = self.logic[self.logic.index("export function appendSlateVersion(slate,"):]
        fn = fn[:fn.index("/**\n * When the latest published version locks")]
        # A new object, with the existing chain carried across untouched.
        self.assertIn("const chain = slateVersions(slate);", fn)
        self.assertIn("versions: [...chain, entry],", fn)
        self.assertIn("const version = previous.version + 1;", fn)
        # The latest values are mirrored up so existing readers resolve to them.
        self.assertIn("fixtureIds,", fn)
        # Nothing in here mutates a prior entry.
        for mutation in ("chain[", "previous.fixtureIds =", ".push(", ".splice("):
            if mutation == "chain[":
                continue
            self.assertNotIn(mutation, fn, mutation)

    def test_a_slate_without_a_version_is_version_one(self):
        self.assertIn("export const slateVersion = (slate) =>", self.logic)
        self.assertIn("export function slateVersions(slate)", self.logic)
        chain = self.logic[self.logic.index("export function slateVersions(slate)"):]
        chain = chain[:chain.index("/** What an amendment did")]
        self.assertIn("if (Array.isArray(slate.versions) && slate.versions.length) return slate.versions;", chain)
        self.assertIn("version: 1,", chain)

    def test_the_lock_is_the_earliest_kickoff_with_no_grace(self):
        fn = self.logic[self.logic.index("export function slateLockAt(slate, pool = null)"):]
        fn = fn[:fn.index("/** Has the latest published version locked?")]
        # The earliest kickoff among the LATEST version's fixtures, live pool
        # first and the snapshot as fallback.
        self.assertIn("Math.min(...times)", fn)
        self.assertIn("slate?.snapshot?.fixtures", fn)
        locked = self.logic[self.logic.index("export function slateIsLocked(slate, nowMs, pool = null)"):]
        locked = locked[:locked.index("// ---")] if "// ---" in locked else locked[:400]
        # >= , not > : the kickoff itself freezes it. No grace window.
        self.assertIn("nowMs >= at", locked)

    def test_amendment_is_refused_after_lock_with_no_override(self):
        fn = self.worker[self.worker.index("async function amendSlate(env, league, period,"):]
        fn = fn[:fn.index("/** \"2 fixtures added, 1 removed\"")]
        self.assertIn('return { amended: false, reason: "locked", lockAt, slate: normaliseSlate(existing) };', fn)
        # No force/override parameter exists on this path at all.
        for override in ("force", "override", "ignoreLock"):
            self.assertNotIn(override, fn, override)
        self.assertIn("the first fixture has kicked off — this week\u2019s line-up is final".replace("\u2019", "'"), self.worker)

    def test_an_amendment_notifies_once_per_version(self):
        fn = self.worker[self.worker.index("async function amendSlate(env, league, period,"):]
        fn = fn[:fn.index("/** \"2 fixtures added, 1 removed\"")]
        self.assertIn("`amend-v${next.version}`", fn)
        self.assertIn('title: "Line-up updated"', fn)
        self.assertIn("update your picks before kick-off.", fn)
        # Pushes can carry a title now, not just a body.
        self.assertIn('const alert = typeof message === "string" ? message : { title: message.title, body: message.body };', self.worker)

    def test_the_fallback_still_never_touches_a_published_week(self):
        fn = self.worker[self.worker.index("async function applyFallback(env, league, period, roundFixtures"):]
        fn = fn[:fn.index("/**\n * Folds a reschedule into a PUBLISHED slate")]
        self.assertIn('if (isPublishedSlate(stored)) return { published: false, reason: "alreadyPublished" };', fn)
        self.assertNotIn("amendSlate", fn, "the safety net never amends a line-up somebody chose")

    # --- the nickname fix -------------------------------------------------

    def test_a_rename_writes_through_the_cache_and_repaints(self):
        self.assertIn("function applyNickLocally(code, memberUid, nick)", self.app)
        fn = self.app[self.app.index("function applyNickLocally(code, memberUid, nick)"):]
        fn = fn[:fn.index("/**\n * Warms the cache")]
        # The live state, the round table and the cached copy all follow.
        self.assertIn("cacheLeagueState(leagueState);", fn)
        self.assertIn("roundState = { ...roundState, table: rename(roundState.table)", fn)
        self.assertIn("leagueStates = { ...leagueStates, [code]:", fn)
        # And the rename repaints before waiting on the server. That now lives
        # in the nick dialog's submit handler rather than the click branch,
        # because prompt() was replaced with a real field.
        handler = self.app[self.app.index('document.getElementById("nickForm").addEventListener'):]
        handler = handler[:handler.index('document.getElementById("nickDialog").addEventListener')]
        self.assertIn("applyNickLocally(code, uid(), result.nick);", handler)
        self.assertLess(handler.index("applyNickLocally"), handler.index("await loadLeagueState()"))
        self.assertLess(handler.index("render();"), handler.index("await loadLeagueState()"))


class MyPredictionsTests(unittest.TestCase):
    """Clean removal of dropped picks, and the league-sectioned layout."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()

    # --- A. clean removal ------------------------------------------------

    def test_a_pick_is_hidden_not_deleted(self):
        fn = self.app[self.app.index("function hiddenPickIds(contexts"):]
        fn = fn[:fn.index("/** A fixture by id")]
        # Hidden = dropped somewhere AND asked for by nobody.
        self.assertIn("if (!contexts.length) return hidden;", fn)
        self.assertIn("if (!stillAsked.has(id)) hidden.add(id);", fn)
        # Nothing in the whole view deletes a pick.
        view = self.app[self.app.index("// --- My Predictions ---"):]
        view = view[:view.index("function leagueSwitcher")]
        for destructive in ("delete picks[", "picks = {}", "removeItem(STORAGE.picks"):
            self.assertNotIn(destructive, view, destructive)

    def test_the_count_is_n_of_m_over_the_published_slate(self):
        # v1.7.1: the count is the action summary, over the host's published
        # slate, and counted once per FIXTURE so overlapping leagues cannot
        # ask for the same prediction twice.
        view = self.app[self.app.index("function picksView() {"):]
        view = view[:view.index("\n}\n")]
        self.assertIn("pickActionSummary(slots)", view)
        counter = self.app[self.app.index("function pickCounts(slots)"):]
        counter = counter[:counter.index("\n}\n")]
        for line in ("const required = new Set();", "const made = new Set();",
                     "const outstanding = new Set();", "required.add(id);"):
            self.assertIn(line, counter, line)
        self.assertIn("return { required: required.size, made: made.size, outstanding: outstanding.size };", counter)

    def test_the_dropped_set_comes_from_the_version_deltas(self):
        # The app cannot derive 'dropped' from a slate's latest state; the
        # worker walks the version chain and hands both sets over.
        self.assertIn("for (const entry of slateVersions(slate)) {", self.worker)
        self.assertIn("for (const id of entry.changed?.removed || []) droppedFixtureIds.add(String(id));", self.worker)
        # A fixture put back is not dropped.
        self.assertIn("const dropped = [...droppedFixtureIds].filter((id) => !lineup.includes(id));", self.worker)
        self.assertIn("lineupFixtureIds: lineup,", self.worker)
        self.assertIn("droppedFixtureIds: dropped,", self.worker)

    # --- B. the sectioned layout ------------------------------------------

    def test_my_picks_is_one_league_and_one_published_slate(self):
        # v1.7 Slice B supersedes the per-league sectioned layout: My Picks is
        # the SELECTED league's current published slate and nothing else (B1),
        # resolved by the very same functions Matchweek uses so the two screens
        # cannot disagree about which fixtures this week contains.
        view = self.app[self.app.index("function picksView()"):]
        view = view[:view.index("function leagueSwitcher")]
        self.assertIn("const state = matchweekLeagueState();", view)
        self.assertIn("const plan = matchweekSlate(state);", view)
        self.assertIn("const slots = matchweekSlots(plan);", view)
        # No sections, no week folding, and above all no competition calendar.
        for gone in ("pickSection(", "pickWeekGroups(", "groupedMatchdays(", "leaguePickContexts("):
            self.assertNotIn(gone, view, gone)
        # An unpublished slate gets the non-negotiable empty state, not a list.
        self.assertIn("matchweekEmpty()", view)

    def test_sections_are_week_grouped_by_that_leagues_own_shape(self):
        fn = self.app[self.app.index("function pickWeekGroups(list, mixed)"):]
        fn = fn[:fn.index("function pickEntry(fixture, note, reveal = null)")]
        self.assertIn("mixed", fn)
        # v1.10: a mixed league keys on its round slot from the cutoff, and on
        # its legacy Tuesday–Monday window before it — one shared definition.
        self.assertIn("mixedPeriodOf(fixture)", fn)
        self.assertIn("(fixture?.slotEra ? (fixture.slot || null) : windowKeyFor(fixture?.startAt))", self.app)
        self.assertIn("`Matchweek ${period}`", fn)
        # Labelled by date range, not week number: the number belongs to the
        # active league's ordering, which is not this league's.
        self.assertIn("weekDateRange(period)", fn)
        self.assertIn(".pick-week-label", self.css)

    def test_a_shared_fixture_says_so_in_both_sections(self):
        fn = self.app[self.app.index("function sharedLeagueNote(fixtureId, contexts, thisCode)"):]
        fn = fn[:fn.index("function picksView()")] if "function picksView()" in fn else fn[:900]
        self.assertIn("league.code !== thisCode && league.lineup.has(String(fixtureId))", fn)
        self.assertIn("Also in ${escapeHTML(others.join(\", \"))}", fn)
        self.assertIn("one pick counts in both", fn)
        self.assertIn(".pick-shared", self.css)

    def test_one_pick_per_fixture_is_still_the_model(self):
        # Sections render the same matchCard, which reads and writes the one
        # picks[matchId] entry — so editing in either section is one edit.
        # The card now also carries the section it was drawn in, so a settled
        # card can reveal its OWN league's week rather than the active one's.
        self.assertIn(
            "return `<div class=\"pick-entry\">"
            "${matchCard(fixture, { resultFirst: true, reveal })}${note}</div>`;",
            self.app)
        saver = self.app[self.app.index("async function savePick(matchId, p1, p2)"):]
        saver = saver[:saver.index("document.addEventListener(\"submit\"")]
        self.assertIn("picks[matchId] = { p1, p2, savedAt: Date.now() };", saver)

    def test_league_sections_collapse_and_remember(self):
        fn = self.app[self.app.index("function pickSection(title, subtitle, groups, contexts, code)"):]
        fn = fn[:fn.index("function picksView()")]
        # A native details/summary, so the chevron and keyboard both work.
        self.assertIn('<details class="pick-section" data-pick-section=', fn)
        self.assertIn("<summary class=\"pick-section-head\">", fn)
        # Default expanded: only the collapsed ones are remembered.
        self.assertIn("const open = !collapsedPickSections.has(key);", fn)
        self.assertIn("${open ? \" open\" : \"\"}", fn)
        self.assertIn("let collapsedPickSections = new Set(readJSON(STORAGE.pickSections, []));", self.app)
        self.assertIn('pickSections: "prem_oracle_pick_sections",', self.app)
        # The other-predictions section collapses on the same mechanism.
        self.assertIn('const key = code || "__other";', fn)

    def test_a_collapsed_header_still_shows_its_pick_count(self):
        fn = self.app[self.app.index("function pickSection(title, subtitle, groups, contexts, code)"):]
        fn = fn[:fn.index("function picksView()")]
        # Counted from the section's own groups, and rendered in the header
        # rather than the body, so collapsing cannot hide it.
        self.assertIn("const count = groups.reduce((total, group) => total + group.matches.length, 0);", fn)
        self.assertIn('<span class="pick-section-count">${countPhrase(count, count === 1 ? "pick" : "picks")}</span>', fn)
        header_end = fn.index('</summary>')
        self.assertLess(fn.index('pick-section-count'), header_end, 'the count must be inside the summary')
        self.assertIn(".pick-section-count", self.css)

    def test_toggling_a_section_persists_it(self):
        handler = self.app[self.app.index('document.addEventListener("toggle"'):]
        handler = handler[:handler.index("// --- Per-competition notification preferences")]
        self.assertIn('const section = event.target.closest?.("[data-pick-section]");', handler)
        self.assertIn("if (section.open) collapsedPickSections.delete(key);", handler)
        self.assertIn("else collapsedPickSections.add(key);", handler)
        self.assertIn("localStorage.setItem(STORAGE.pickSections, JSON.stringify([...collapsedPickSections]));", handler)
        # The day-card browser that kept its own separate memory is gone.
        self.assertNotIn("data-day-card", handler)

    def test_the_chevron_turns_with_the_section(self):
        self.assertIn('.pick-section-head::after', self.css)
        self.assertIn('content: "⌄";', self.css)
        self.assertIn(".pick-section[open] > .pick-section-head::after { transform: rotate(180deg); }", self.css)
        # The default marker is suppressed so only our chevron shows.
        self.assertIn(".pick-section-head::-webkit-details-marker { display: none; }", self.css)
        self.assertIn("list-style: none;", self.css[self.css.index(".pick-section-head {"):])

    def test_my_picks_loads_every_leagues_state_and_fixtures(self):
        nav = self.app[self.app.index("async function navigateToView(requested)"):]
        nav = nav[:nav.index("// Publishes the slate")]
        self.assertIn('if (currentView === "picks") {', nav)
        self.assertIn("await prefetchLeagueStates();", nav)
        self.assertIn("await loadFixturesForLeagues();", nav)
        # The side map never disturbs the active league's fixture list.
        loader = self.app[self.app.index("async function loadFixturesForLeagues()"):]
        loader = loader[:loader.index("function rememberCompetition(codes)")]
        self.assertIn("extraFixtures = next;", loader)
        self.assertNotIn("fixtures =", loader)


class LeagueSwitchAndShareTests(unittest.TestCase):
    """Build 10 field reports: crossed-over nicknames, and a slow share sheet."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()

    # --- the stale-response guard ----------------------------------------

    def test_a_league_fetch_takes_a_ticket(self):
        self.assertIn("let leagueStateRequest = 0;", self.app)
        fn = self.app[self.app.index("async function loadLeagueState(generation = navGeneration, { roundStarted = false } = {})"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("const ticket = ++leagueStateRequest;", fn)
        self.assertIn("const requested = activeLeague;", fn)
        self.assertIn("ticket !== leagueStateRequest || requested !== activeLeague", fn)
        # The request names the league it asked for, not whichever is active by
        # the time the line runs.
        self.assertIn("fetchState(seasonStatePath(requested)", fn)
        self.assertIn("const seasonStatePath = (code) =>", self.app)
        self.assertNotIn("/state?code=${encodeURIComponent(activeLeague)}", fn)

    def test_a_superseded_answer_is_cached_but_not_painted(self):
        fn = self.app[self.app.index("async function loadLeagueState(generation = navGeneration, { roundStarted = false } = {})"):]
        fn = fn[:fn.index("\n}")]
        # It is still true about its own league, so the cache keeps it...
        self.assertLess(fn.index("cacheLeagueState(state);"), fn.index("if (superseded()) return;"))
        # ...but only the newest may become the state on screen.
        self.assertLess(fn.index("if (superseded()) return;"), fn.index("leagueState = state;"))
        # Errors are gated the same way: a dead league must not blank a live one.
        self.assertIn("forgetLeagueState(requested);", fn)
        self.assertIn("removeStoredLeague(requested);", fn)
        self.assertEqual(fn.count("if (superseded()) return;"), 3)

    def test_the_round_table_guards_on_its_period_too(self):
        fn = self.app[self.app.index("async function loadRoundState(generation = navGeneration)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("const ticket = ++roundStateRequest;", fn)
        self.assertIn("const period = selectedPeriod;", fn)
        self.assertIn("String(period) !== String(selectedPeriod)", fn)
        self.assertIn("requested !== activeLeague", fn)

    def test_a_rename_only_touches_its_own_league(self):
        fn = self.app[self.app.index("function applyNickLocally(code, memberUid, nick)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("leagueState.code === code", fn)
        self.assertIn("roundState.code === code", fn)
        # Every rename in here is scoped; none reaches an unnamed table.
        self.assertNotIn("if (roundState && !roundState.error) {", fn)

    def test_the_rename_banner_does_not_outlive_its_league(self):
        fn = self.app[self.app.index("function setActiveLeague(code, refresh = true)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("const next = code || \"\";", fn)
        # Still only on a real switch — the branch now also closes the open
        # Matchweek card, because two leagues can publish the same fixture.
        self.assertIn("if (next !== activeLeague) {", fn)
        self.assertIn("clearFlash();", fn)
        self.assertIn("expandedPickId = null;", fn)
        # The banner names no league, so it can only be read as the one on screen.
        self.assertIn("setFlash(`Now showing as ${result.nick} in this league`);", self.app)

    # --- repaints and taps -------------------------------------------------

    def test_a_repaint_that_changes_nothing_is_not_made(self):
        fn = self.app[self.app.index("function render(options = {})"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("const changed = html !== renderedHTML;", fn)
        self.assertIn("if (changed) {", fn)
        self.assertIn("app.innerHTML = html;", fn)
        self.assertIn("renderedHTML = html;", fn)
        # A strip nobody rebuilt is not re-centred under a viewer scrolling it.
        self.assertIn("if (changed) centreWeekStrip();", fn)

    def test_a_repaint_is_held_for_the_length_of_a_tap(self):
        fn = self.app[self.app.index("function render(options = {})"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn('if (tapInProgress) { heldRender = options; traceTap("render-held", {}); return; }', fn)
        flush = self.app[self.app.index("function flushHeldRender(releasedBy)"):]
        flush = flush[:flush.index("\n}")]
        self.assertIn("tapInProgress = false;", flush)
        self.assertIn("if (held) render(held);", flush)

    def test_every_way_a_tap_can_end_releases_the_repaint(self):
        for release in (
            'flushHeldRender("pointercancel");',
            'setTimeout(() => flushHeldRender("pointerup"), 0);',
            'document.addEventListener("click", flushHeldRender);',
        ):
            self.assertIn(release, self.app, release)
        # And a finger simply held down cannot freeze the screen.
        self.assertIn('setTimeout(() => flushHeldRender("watchdog-500ms"), 500);', self.app)
        # Every release names itself, so the trace says which one fired.
        for mechanism in ("pointerup", "pointercancel", "watchdog-500ms"):
            self.assertIn(f'flushHeldRender("{mechanism}")', self.app, mechanism)
        # The click flush is registered after the handler that acts on the tap,
        # so the button is never replaced before its own click is delivered.
        self.assertLess(
            self.app.index('document.addEventListener("click", async (event) => {'),
            self.app.index('document.addEventListener("click", flushHeldRender);'),
        )

    # --- the share gesture -------------------------------------------------

    def test_the_share_call_is_synchronous(self):
        fn = self.app[self.app.index("function shareNow({ title, text, url })"):]
        fn = fn[:fn.index("\n}")]
        self.assertNotIn("await", fn, "an await here would end the tap")
        self.assertNotIn("async", fn)
        self.assertIn("opening = plugin.share({ title, text, url, dialogTitle: title });", fn)
        # The waiting happens after, on the promise the tap already started.
        # v1.8.1: the waiting now also reports the outcome, for the
        # share-after-save prompt; a cancel is still an answer, not a failure.
        self.assertIn('return opening.then(() => "shared", (error) => {', fn)
        self.assertIn('if (error?.name === "AbortError"', fn)

    def test_the_invite_text_is_prepared_not_fetched(self):
        fn = self.app[self.app.index("function leagueInvite(code)"):]
        fn = fn[:fn.index("\n}")]
        self.assertNotIn("await", fn)
        self.assertIn("const url = inviteLinkFor(code);", fn)
        self.assertIn("Join my Prem Oracle league ${code}", fn)

    def test_share_branches_sit_above_every_await(self):
        handler = self.app[self.app.index('document.addEventListener("click", async (event) => {'):]
        head = handler[:handler.index('const leagueCountStep = event.target.closest')]
        code = re.sub(r"//[^\n]*", "", head)
        self.assertNotIn("await", code, "the share sheet must be raised inside the tap")
        self.assertIn('event.target.closest("[data-share-league]")', code)
        self.assertIn("shareNow(leagueInvite(share.dataset.shareLeague));", code)
        self.assertIn('event.target.closest("[data-export-league-table]")', code)
        self.assertIn("shareCardNow(exportBtn.dataset.shareSurface || undefined);", code)

    def test_the_share_card_is_drawn_inside_the_tap(self):
        # Build 19 had to wait on toBlob before it could share, which on iOS
        # ends the tap and loses the sheet. Nothing on this path awaits.
        for name in ("function shareCardNow(surface = shareSurface())", "function cardPng(canvas, filename)",
                     "function shareCardFile(pages)"):
            fn = self.app[self.app.index(name):]
            fn = fn[:fn.index("\n}")]
            self.assertNotIn("await", fn, name)
            self.assertNotIn("async", fn, name)
        png = self.app[self.app.index("function cardPng(canvas, filename)"):]
        png = png[:png.index("\n}")]
        self.assertIn('canvas.toDataURL("image/png")', png)
        self.assertNotIn(".toBlob(", self.app, "toBlob is asynchronous and would end the tap")
        # The one thing that must wait is the native write, and it waits after
        # the tap on its own promise rather than in front of the share.
        native = self.app[self.app.index("async function shareCardNatively(pages)"):]
        native = native[:native.index("\n}")]
        self.assertIn('directory: "CACHE"', native)
        # Every page in one sheet: a paged table is one action, not three.
        self.assertIn("files: uris", native)
        # 1.12.3 (Adam): and nothing else — no title, text or url beside the picture.
        self.assertIn("await Share.share({ files: uris });", native)
        self.assertIn("uris.push(uri);", native)

    def test_the_weekly_card_is_available_from_publication(self):
        # v1.7 Slice C / M9 reverses the settlement gate deliberately: a week in
        # progress is exactly when people want to send the table, so the card
        # ships from publication onward and states honestly how far through it
        # is. Withholding it was a rule about tidiness, not about honesty.
        state = self.app[self.app.index("function shareCardState(surface = shareSurface())"):]
        state = state[:state.index("\n}")]
        self.assertNotIn("shares once it's settled", state)
        # ...but no earlier than publication: a table alone is not a slate.
        self.assertIn("const slate = weeklySharePublished(round, period);", state)
        self.assertIn("const ready = !!(slate && round && !round.error && round.table?.length);", state)
        gate = self.app[self.app.index("function weeklySharePublished(round, period)"):]
        gate = gate[:gate.index("\n}")]
        self.assertIn("round.code !== activeLeague", gate)
        self.assertIn('String(slate.period ?? slate.matchweek) !== String(period)', gate)
        self.assertIn('slate.status !== "published"', gate)
        # The honest state is the card's, in exactly the three permitted shapes.
        status = self.app[self.app.index("function weeklyShareStatus(round)"):]
        status = status[:status.index("\n}")]
        self.assertIn("${week} · not started · 0 of ${total} fixtures", status)
        self.assertIn("${week} · in progress · after ${terminal} of ${total}", status)
        self.assertIn("${week} · Final", status)
        # Final FAILS CLOSED: the server's completion and the terminal count
        # must agree, and a disagreement is recorded rather than blessed.
        self.assertIn("const claimsComplete = round?.complete === true;", status)
        self.assertIn("const evidenceComplete = total > 0 && terminal === total;", status)
        self.assertIn("if (claimsComplete && evidenceComplete)", status)
        self.assertIn("noteWeeklyFinalMismatch({", status)
        # A postponed fixture is not terminal merely for being postponed.
        counter = self.app[self.app.index("function weeklyTerminalCount(round)"):]
        counter = counter[:counter.index("\n}")]
        self.assertNotIn("isPostponed", counter)
        self.assertIn("entry?.voided === true || (!!fixture && isVoidFixture(fixture))", counter)

    def test_a_share_card_reads_only_what_the_panel_already_holds(self):
        # The KV-read lesson: a card must never cost a request.
        for name in ("function weeklyCardModel(state, round)", "function seasonCardModel(state)",
                     "function drawWeeklyResultCard(state, round)", "function drawSeasonTableCard(state)",
                     "function shareCardNow(surface = shareSurface())"):
            fn = self.app[self.app.index(name):]
            fn = fn[:fn.index("\n}")]
            for reach in ("fetch(", "api(", "loadRoundState", "loadLeagueState", "fetchState"):
                self.assertNotIn(reach, fn, f"{name} must not reach the network with {reach}")


class ScheduleTabTests(unittest.TestCase):
    """A tab tap is answered on the tap, and a week costs nothing until opened."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()

    def test_every_tab_acknowledges_the_tap_before_working(self):
        nav = self.app[self.app.index("async function navigateToView(requested)"):]
        nav = nav[:nav.index("\n}")]
        self.assertIn("if (paintShell(view)) await nextPaint();", nav)
        self.assertLess(nav.index("paintShell(view)"), nav.index("render({ scrollTop: true })"))
        # The rule is not one view's: every reachable view has a shell — and
        # the legacy id is translated to one rather than rendered.
        shells = self.app[self.app.index("const VIEW_SHELLS = {"):self.app.index("const loadingLine =")]
        for view in ("picks", "league", "today", "rules"):
            self.assertIn(f"{view}:", shells, view)
        self.assertNotIn("schedule:", shells)
        self.assertIn("const view = normaliseView(requested);", nav)

    def test_the_schedule_shell_is_literal_and_data_independent(self):
        # The old shell called scheduleFilters() -> weekStrip() ->
        # periodsInOrder(), so "the cheap thing we paint first" walked the
        # fixture list. On Adam's phone it did not reach the DOM until 2908ms.
        shells = self.app[self.app.index("const VIEW_SHELLS = {"):self.app.index("const loadingLine =")]
        shells = re.sub(r"//[^\n]*", "", shells)   # the comment names what it replaced
        for computed in (
            "scheduleFilters(", "weekStrip(", "periodsInOrder(", "scheduleWindow(",
            "scheduleView(", "groupedPeriods(", "matchCard(", "fixtureRow(",
            "leagueState", "fixtures.", "fixtures[",
        ):
            self.assertNotIn(computed, shells, computed)
        # v1.7 Slice A: the same literal shell, renamed (M1).
        self.assertIn("<h2>My Picks</h2>", shells)
        self.assertIn('pulsingStatus("Loading this week…")', shells)
        self.assertNotIn("Prediction schedule", shells)
        self.assertIn(".view-loading", self.css)

    def test_the_acknowledgement_pulses_and_respects_reduced_motion(self):
        self.assertIn('role="status" aria-live="polite"', self.app)
        self.assertIn(".view-loading.is-pulsing { animation: view-pulse", self.css)
        block = self.css[self.css.index("@media (prefers-reduced-motion: reduce) {"):]
        self.assertIn("animation: none", block[:block.index("}", block.index(".view-loading.is-pulsing"))])

    def test_the_shell_bypasses_the_tap_hold_and_the_dedupe(self):
        paint = self.app[self.app.index("function paintShell(view)"):]
        paint = paint[:paint.index("\n}")]
        # render() is held for the length of a tap, and a tab tap is a tap.
        self.assertNotIn("render(", paint)
        self.assertIn("app.innerHTML = html;", paint)
        self.assertIn("renderedHTML = null;", paint)
        self.assertIn("markActiveTab();", paint)

    def test_the_pause_is_long_enough_to_actually_paint(self):
        block = self.app[self.app.index("const nextPaint ="):]
        block = block[:block.index("async function navigateToView")]
        self.assertIn("requestAnimationFrame", block)
        self.assertIn("setTimeout(", block)
        # The moment the shell reaches the glass is recorded, not assumed.
        self.assertIn('traceTap("shell-painted", {});', block)

    def test_the_season_browser_and_its_second_row_builder_are_gone(self):
        # Adam's v1.7 ruling folded the week into My Picks. The lazy day-card
        # browser was the other implementation of a fixture row, and two of
        # them is how they drift, so it goes with the tab.
        for gone in ("function dayBody(", "function fillDayBody(", "function groupedPeriods(",
                     "function periodIsOpen(", "function scheduleView(", "function fixtureRow(",
                     "function expandFixture(", "function matchweekView(", "expandedFixtureId",
                     "matchdayFilter", "openScheduleDates", "scheduleFullSeason",
                     "data-full-season", "data-schedule-scope", "[data-day-card]"):
            self.assertNotIn(gone, self.app, gone)
        # One row builder, and an expansion builds exactly what it would have.
        self.assertEqual(self.app.count("function pickRow("), 1)
        expand = self.app[self.app.index("function expandPick(id)"):]
        expand = expand[:expand.index("\n}")]
        self.assertIn("pickRowBody(fixture, pickEditable(fixture))", expand)

    def test_the_week_is_read_from_the_slate_not_scanned_from_the_season(self):
        slots = self.app[self.app.index("function matchweekSlots(plan)"):]
        slots = slots[:slots.index("\n}")]
        self.assertIn("plan.ids.map(", slots)
        view = self.app[self.app.index("function picksView()"):]
        view = view[:view.index("\n}")]
        self.assertNotIn("fixtures.filter", view)
        self.assertNotIn("fixtures.map", view)


class NamesAndViewportTests(unittest.TestCase):
    """Build 12: nobody is Anon by accident, and the keyboard cannot leave the
    page displaced."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()

    # --- A. names ---------------------------------------------------------

    def test_the_join_form_asks_for_a_name(self):
        view = self.app[self.app.index("function leagueView()"):]
        view = view[:view.index("function rulesView()")]
        self.assertIn('<input id="joinNick" name="joinNick" maxlength="24"', view)
        # Prefilled with whatever is already known, and required either way.
        self.assertIn('value="${escapeHTML(playerName)}"', view)
        self.assertIn("required", view)
        self.assertIn("This is what your mates will see", view)

    def test_joining_sends_the_name_and_keeps_it(self):
        handler = self.app[self.app.index('if (event.target.matches("[data-join-league]")) {'):]
        handler = handler[:handler.index("if (event.target.matches(\"[data-restore]\"))")]
        self.assertIn('const nick = String(data.get("joinNick") || "").trim().slice(0, 24);', handler)
        self.assertIn('api("/join", { uid: uid(), nickname: playerName || nick, nick, code })', handler)
        # A first-time joiner ends up with a profile name too.
        self.assertIn("if (!playerName) {", handler)
        self.assertIn("localStorage.setItem(STORAGE.name, playerName);", handler)

    def test_saving_a_profile_name_reaches_the_server(self):
        self.assertIn("syncProfileName();", self.app)
        fn = self.app[self.app.index("async function syncProfileName()"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn('api("/profile", { uid: uid(), nickname: playerName })', fn)
        # Only the leagues the server says it changed are repainted.
        self.assertIn("for (const code of result.updated || []) applyNickLocally(code, uid(), result.nickname);", fn)

    def test_a_name_held_from_before_still_reaches_the_server(self):
        # Everyone already carrying a display name would otherwise stay "Anon"
        # in their leagues until they happened to re-save it.
        self.assertIn(
            "if (playerName && localStorage.getItem(STORAGE.syncedName) !== playerName) syncProfileName();",
            self.app,
        )
        self.assertIn('syncedName: "prem_oracle_synced_name",', self.app)
        # Once per name, not once per launch.
        fn = self.app[self.app.index("async function syncProfileName()"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("localStorage.setItem(STORAGE.syncedName, playerName);", fn)
        self.assertLess(fn.index('api("/profile"'), fn.index("STORAGE.syncedName"))

    def test_the_profile_dialog_explains_the_split(self):
        self.assertIn("Used in your leagues unless you set a league name.", self.html)
        self.assertIn(".field-hint", self.css)

    def test_the_server_only_replaces_the_default_nick(self):
        fn = self.worker[self.worker.index("async function setProfile(env, body)"):]
        fn = fn[:fn.index("\nasync function updateLeagueNick")]
        self.assertIn("if (member.nick && member.nick !== DEFAULT_NICK) { kept.push(code); continue; }", fn)
        self.assertIn("nick: nickname", fn)
        # One definition of the default, shared with the fallback that creates it.
        self.assertIn("DEFAULT_NICK,", self.worker)
        logic = (ROOT / "worker/src/logic.js").read_text()
        self.assertIn('export const DEFAULT_NICK = "Anon";', logic)
        self.assertIn("|| DEFAULT_NICK;", logic)

    def test_join_requires_a_name_and_arbitrates_it_atomically(self):
        fn = self.worker[self.worker.index("async function joinLeague(env, body)"):]
        fn = fn[:fn.index("\n}")]
        # B: one effective non-empty display name is required; a nameless request
        # refuses with no mutation.
        self.assertIn('const offered = String(body.nick || body.nickname || "").trim();', fn)
        self.assertIn('if (!offered) return json({ error: "A display name is required to join." }, 400, env);', fn)
        # A: no atomic authority -> fail closed, before any read of the roster.
        self.assertIn("if (!registrarEnabled(env)) return registrarUnavailable(env);", fn)
        self.assertLess(fn.index("registrarEnabled(env)) return registrarUnavailable"),
                        fn.index("await members(env, league)"))
        # A: the FINAL activation is the last authoritative mutation. begin
        # reserves the name; the PROVISIONAL membership and the account/recovery/
        # league link are all prepared while the claim is still pending (hidden by
        # the registrar); resolveCommit ACTIVATES last, and nothing is written
        # after it. So a lost or rejected join surfaces no visible membership, and
        # a definitive refusal removes only what the attempt owns.
        self.assertIn('registrarCall(env, code, "begin"', fn)
        self.assertIn("resolveCommit(env, code, { uid, norm: begin.norm, fence: begin.fence, since })", fn)
        self.assertLess(fn.index('registrarCall(env, code, "begin"'), fn.index("leagueMemberKey(code, uid), {"))
        self.assertLess(fn.index("leagueMemberKey(code, uid), {"), fn.index("ensureUser(env, uid"))
        self.assertLess(fn.index("ensureUser(env, uid"), fn.index("user.leagues = "))
        self.assertLess(fn.index("user.leagues = "), fn.index("resolveCommit(env, code"))
        # Nothing authoritative is written after activation: every membership and
        # account write is positioned before resolveCommit, and the block after
        # the verdict only cleans up (on refusal) or returns.
        after = fn[fn.index("resolveCommit(env, code"):]
        self.assertNotIn("await ensureUser", after)
        self.assertNotIn("leagueMemberKey(code, uid), {", after)  # no provisional/visible member write after activation
        # A: an unknown activation (resolveCommit -> null) is never a 200.
        self.assertIn("if (!activation) return registrarUnavailable(env);", fn)
        # Durable attempt context is recorded BEFORE the first provisional write,
        # so a crash (even one whose league is then deleted) can always be
        # recovered; it is cleared on a confirmed activation.
        self.assertIn('kvPut(env, abortIntentKey(code, uid),', fn)
        self.assertLess(fn.index("abortIntentKey(code, uid),"), fn.index("leagueMemberKey(code, uid), {"))
        self.assertIn("await env.KV.delete(abortIntentKey(code, uid));", fn)
        # A definitive refusal runs the durable, resumable, attempt-owned abort;
        # a stranded cleanup (or a gone league) is recovered at the head of a join.
        self.assertIn("runAbortCleanup(env, code, uid", fn)
        # The abort protocol is fence-validated and never a generic release.
        cleanup = self.worker[self.worker.index("async function runAbortCleanup(env, code, uid, ctx)"):]
        cleanup = cleanup[:cleanup.index("\n}")]
        self.assertIn('registrarCall(env, code, "abort"', cleanup)
        self.assertIn('registrarCall(env, code, "finishAbort"', cleanup)
        # B: an active teardown fence refuses the join (never rejoins over a removal).
        self.assertIn("if (begin.fenced)", fn)
        # The membership stores the offered name, normalised — never a raw or Anon guess.
        self.assertIn("nick: normNick(offered),", fn)
        # The old best-effort fallback is gone: no non-atomic claim path remains.
        self.assertNotIn("claimLeagueNick", self.worker)
        # resolveCommit fences the attempt and re-reads on an unknown verdict.
        resolve = self.worker[self.worker.index("async function resolveCommit(env, code, args)"):]
        resolve = resolve[:resolve.index("\n}")]
        self.assertIn('registrarCall(env, code, "commit"', resolve)
        self.assertIn("return null;", resolve)  # persistently-unknown -> caller fails closed

    def test_renaming_uses_a_real_field_not_a_prompt(self):
        # prompt() returns null both when WKWebView declines to show it and when
        # the viewer cancels, so a rename could fail with no feedback at all.
        code_only = re.sub(r"//[^\n]*", "", self.app)   # comments may name it
        self.assertNotIn("prompt(", code_only)
        self.assertIn('<dialog id="nickDialog">', self.html)
        self.assertIn('<input id="leagueNick" name="leagueNick" maxlength="24"', self.html)
        self.assertIn("required", self.html[self.html.index('id="leagueNick"'):self.html.index("</dialog>", self.html.index('id="leagueNick"'))])
        handler = self.app[self.app.index('const nick = event.target.closest("[data-league-nick]");'):]
        handler = handler[:handler.index("const kick = event.target.closest")]
        self.assertIn("openNickDialog(nick.dataset.leagueNick);", handler)

    def test_a_failed_rename_always_says_so(self):
        fn = self.app[self.app.index('document.getElementById("nickForm").addEventListener'):]
        fn = fn[:fn.index("document.getElementById(\"nickDialog\").addEventListener")]
        self.assertIn('api("/league/nick", { uid: uid(), code, nick: trimmed })', fn)
        self.assertIn('setFlash(error.message, "error");', fn)
        self.assertIn("applyNickLocally(code, uid(), result.nick);", fn)
        # And it prefills with the name in force for that league.
        opener = self.app[self.app.index("function openNickDialog(code)"):]
        opener = opener[:opener.index("\n}")]
        self.assertIn("leagueState?.table?.find((row) => row.uid === uid())?.nick || playerName", opener)
        self.assertIn("dialog.showModal();", opener)

    # --- B. the viewport --------------------------------------------------

    def test_the_keyboard_cannot_leave_the_page_displaced(self):
        fn = self.app[self.app.index("function restoreViewport()"):]
        fn = fn[:fn.index("\n}\n")]
        self.assertIn("window.scrollTo(0, 0);", fn)
        self.assertIn("document.scrollingElement.scrollTop = 0;", fn)
        self.assertIn("document.body.scrollTop = 0;", fn)
        # The keyboard animates out, so one correction is not enough.
        self.assertIn("requestAnimationFrame(settle);", fn)
        for delay in ("60", "250", "600"):
            self.assertIn(f"setTimeout(settle, {delay});", fn)

    def test_every_way_the_keyboard_closes_restores_the_viewport(self):
        # Submitting, cancelling, Escape and the close button.
        self.assertIn('document.getElementById("profileDialog").addEventListener("close", restoreViewport);', self.app)
        dismiss = self.app[self.app.index("function dismissKeyboard()"):]
        dismiss = dismiss[:dismiss.index("\n}")]
        self.assertIn("restoreViewport();", dismiss)
        # And a safety net for any scroll at all, since the app never scrolls
        # the document itself.
        self.assertIn('window.addEventListener("scroll", () => {', self.app)
        self.assertIn("if (window.scrollY || document.scrollingElement?.scrollTop) restoreViewport();", self.app)
        # The visual viewport returning to full height is the keyboard leaving.
        self.assertIn("if (vv.height >= tallest - 1) restoreViewport();", self.app)

    def test_the_background_loop_does_not_poll_the_season_state(self):
        # One /state is a ~940-read assembly costing 2.5-3.4s of worker time on
        # a mixed league. Paying that every three minutes, for every open app,
        # to refresh a table nobody may be looking at, is a cost with no
        # matching benefit — the League screen refreshes it when it is read.
        loop = self.app[self.app.index("setInterval(async () => {"):]
        loop = loop[:loop.index("}, 180000);")]
        self.assertNotIn("loadLeagueState", loop)
        self.assertNotIn("loadRoundState", loop)
        # The fixture feed is still refreshed, but only once it is stale.
        self.assertIn("if (Date.now() - fixturesLoadedAt >= FIXTURES_FRESH_MS) {", loop)
        self.assertIn("await loadFixtures();", loop)
        # And the comment must not claim a snapshot read that does not exist.
        preamble = self.app[self.app.index(" * The background refresh, and what it deliberately does NOT do."):]
        preamble = preamble[:preamble.index("setInterval")]
        self.assertIn("no longer polled at all", preamble)
        self.assertNotIn("the league refresh is a snapshot read", self.app)

    def test_opening_the_league_still_refreshes_it(self):
        # Removing the poll is only safe because navigation still refreshes.
        nav = self.app[self.app.index("async function navigateToView(requested)"):]
        nav = nav[:nav.index("\n}")]
        self.assertIn('if (currentView === "league") {', nav)
        self.assertIn("refreshLeague(generation)", nav)

    def test_viewport_scale_is_reported_not_silently_absorbed(self):
        # Scale and offset look alike in a screenshot and are nothing alike
        # underneath: a scroll correction cannot undo page zoom. The numbers
        # are recorded so a scale fault is visible in the next report.
        fn = self.app[self.app.index("function viewportReport()"):]
        fn = fn[:fn.index("\n}")]
        for field in ("scale:", "vvWidth:", "offsetTop:", "innerWidth:", "screenWidth:", "dpr:", "rootFontPx:"):
            self.assertIn(field, fn, field)
        restore = self.app[self.app.index("function restoreViewport()"):]
        restore = restore[:restore.index("\n}\n")]
        self.assertIn('console.warn("Prem Oracle: viewport is scaled", report);', restore)
        self.assertIn("Math.abs(report.scale - 1) > 0.01", restore)
        # Reachable from a support session without a debugger attached.
        self.assertIn("window.premOracleViewport = viewportReport;", self.app)

    def test_the_trace_baseline_is_the_physical_event_not_its_receipt(self):
        # performance.now() inside the listener measures from when JavaScript
        # RECEIVED the event. Any main-thread queueing before that is exactly
        # where a multi-second delay would hide, and it would be invisible.
        fn = self.app[self.app.index("function traceInput(name, event, detail = {})"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("const stamped = eventTime(event);", fn)
        self.assertIn("tapStartedAt = stamped ?? received;", fn)
        self.assertIn("entry.queue = +(received - stamped).toFixed(1);", fn)
        # Receipt is kept alongside, so the trace separates the stages.
        self.assertIn("recv: +(received - tapStartedAt).toFixed(1),", fn)
        # And when no usable timestamp exists, the trace says which baseline it fell back to.
        self.assertIn('entry.baseline = "receipt";', fn)

    def test_event_timestamps_are_normalised_before_they_are_trusted(self):
        fn = self.app[self.app.index("function eventTime(event)"):]
        fn = fn[:fn.index("\n}")]
        # Epoch-based timestamps from older engines are converted, not used raw.
        self.assertIn("raw > 1e12 ? raw - performance.timeOrigin : raw", fn)
        # A future or implausibly old value is not a measurement.
        self.assertIn("if (candidate > now + 1 || candidate < now - 60000) return null;", fn)
        self.assertIn("if (!Number.isFinite(raw) || raw <= 0) return null;", fn)

    def test_queue_delay_is_recorded_for_every_input_event(self):
        for name in ("pointerdown", "pointerup", "pointercancel", "click"):
            self.assertIn(f'traceInput("{name}", event', self.app, name)
        # Touch events too, so the sequence question is settled by the trace.
        self.assertIn('document.addEventListener(name, (event) => traceInput(name, event), true);', self.app)

    def test_the_trace_records_what_happened_rather_than_assuming(self):
        # Every stage the corrections asked for, and pointerType with it, so
        # the event mechanism is observed rather than guessed at.
        for recorded in (
            'traceInput("pointerdown"', 'traceInput("pointerup"', 'traceInput("pointercancel"',
            'traceInput("click"', 'traceTap("shell-inserted"', 'traceTap("shell-painted"',
            'traceTap("render"', 'traceTap("render-held"', 'traceTap("longtask"',
            'traceTap("hold-released"',
        ):
            self.assertIn(recorded, self.app, recorded)
        down = self.app[self.app.index('document.addEventListener("pointerdown", (event) => {'):]
        down = down[:down.index("}, true);")]
        for field in ("pointerType:", "x:", "y:", "target:", "scale:", "offsetTop:"):
            self.assertIn(field, down, field)
        # Touch events are recorded too, so a claim that iOS sends those
        # INSTEAD of pointer events is settled by the trace, not by assertion.
        self.assertIn('for (const name of ["touchstart", "touchend", "touchcancel"])', self.app)
        # Main-thread stalls, which nothing else in the trace could observe.
        self.assertIn('entryTypes: ["longtask"]', self.app)

    def test_a_slow_tap_survives_long_enough_to_be_reported(self):
        # Somebody hits a slow tap and THEN opens diagnostics. If a new tap
        # wiped the record, the only trace ever sent would be of the dialog.
        fn = self.app[self.app.index("function traceInput(name, event, detail = {})"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("recentTaps.push(tapTrace);", fn)
        self.assertIn("if (recentTaps.length > TAP_HISTORY) recentTaps.shift();", fn)
        diag = self.app[self.app.index("function diagnosticsText()"):]
        diag = diag[:diag.index("\n}")]
        self.assertIn("[...recentTaps, tapTrace]", diag)

    def test_diagnostics_are_local_only_and_carry_no_identity(self):
        # The App Privacy label declares no diagnostic collection, and this
        # keeps that true: the viewer copies it and sends it themselves.
        fn = self.app[self.app.index("function diagnosticsText()"):]
        fn = fn[:fn.index("\n}")]
        for identifier in ("uid(", "STORAGE.uid", "activeLeague", "playerName", "leagueCodes", "recovery"):
            self.assertNotIn(identifier, fn, identifier)
        # And nothing transmits it.
        handler = self.app[self.app.index('if (!event.target.closest("[data-copy-diagnostics]")) return;'):]
        handler = handler[:handler.index("});")]
        self.assertIn("navigator.clipboard?.writeText(text)", handler)
        for transmit in ("fetch(", "api(", "XMLHttpRequest", "sendBeacon"):
            self.assertNotIn(transmit, handler, transmit)
        self.assertIn("data-copy-diagnostics", self.html)

    def test_zoom_is_not_disabled(self):
        # Locking scale would be an accessibility regression, and nothing has
        # yet shown it would even address the cause.
        meta = self.html[self.html.index('name="viewport"'):]
        meta = meta[:meta.index(">")]
        self.assertIn("width=device-width", meta)
        self.assertIn("viewport-fit=cover", meta)
        self.assertNotIn("maximum-scale", meta)
        self.assertNotIn("user-scalable", meta)

    def test_the_body_stays_one_viewport_tall_and_unscrolled(self):
        # Pinning the documentElement as well was tried and dropped: the
        # simulator showed it changed nothing, and restoreViewport() is what
        # actually puts the page back.
        body = self.css[self.css.index("body {"):]
        body = body[:body.index("}")]
        self.assertIn("overflow: hidden;", body)
        # position: fixed on the body is still deliberately absent — it breaks
        # iOS Full Keyboard Access, which is a worse bug.
        self.assertNotIn("position: fixed;", body)

    def test_both_slate_states_are_the_same_height(self):
        # The slot holds either "Pick fixtures" or the published lock line plus
        # "Edit line-up", and swaps between them when a stale cached card is
        # replaced by fresh state. Styling both to one height means the buttons
        # below never move, and nothing is held open when the slot is empty.
        # Measured: those three buttons moved 48px stacked, 0px like this.
        view = self.app[self.app.index("function leagueView()"):]
        view = view[:view.index("function rulesView()")]
        self.assertIn('<div class="slate-slot">${hostSlateControl(state)}</div>', view)
        # No reserved empty space: the slot is a plain wrapper with no rule of
        # its own, so an empty one costs nothing.
        self.assertNotIn(".slate-slot {", self.css)

        published = self.css[self.css.index(".slate-notice-published {"):]
        published = published[:published.index("}")]
        self.assertIn("display: flex;", published)      # one row, not stacked
        self.assertIn("align-items: center;", published)
        self.assertIn("min-height: 50px;", published)   # the button's own height
        self.assertIn("margin: 0 0 12px;", published)   # the button's own margin
        banner = self.css[self.css.index(".host-slate-banner {"):]
        self.assertIn("margin: 0 0 12px;", banner[:banner.index("}")])
        # The lock line gives way to the button rather than pushing it down.
        lock = self.css[self.css.index(".lock-line {"):]
        lock = lock[:lock.index("}")]
        self.assertIn("flex: 1;", lock)
        self.assertIn("margin: 0 !important;", lock)

        # The slot leads the results in the table card. (v1.8 §1: administration
        # moved behind Manage leagues, so the table card no longer carries it.)
        self.assertLess(view.index("slate-slot"), view.index("${inner}"))
        card = view[view.index('<section class="league-card">'):view.index("${inner}")]
        self.assertNotIn("leagueSettings", card)                # admin not in the table card
        self.assertIn("leagueSettings(state, isOwner)", view)   # it lives in the manage panel
        settings = self.app[self.app.index("function leagueSettings(state, isOwner)"):]
        settings = settings[:settings.index("\n}")]
        for control in ("league-code", "data-share-league", "data-league-nick",
                        "weeklyCountControl", "data-delete-league"):
            self.assertIn(control, settings)
        self.assertNotIn("slate-slot", settings)

    # --- C. the nav -------------------------------------------------------

    def test_inactive_nav_icons_are_visibly_dimmed(self):
        # v1.8 §7: line icons stroke in currentColor, so a tab reads from BOTH
        # colour (muted vs purple) and opacity — never colour alone — with the
        # text label always present.
        icon = self.css[self.css.index(".bottom-nav .nav-icon {"):]
        icon = icon[:icon.index("}")]
        self.assertIn("opacity: .55;", icon)
        active = self.css[self.css.index(".bottom-nav button.active .nav-icon {"):]
        active = active[:active.index("}")]
        self.assertIn("opacity: 1;", active)


class SeasonPodiumTests(unittest.TestCase):
    """Medals under every name, and the old field still meaning what it did."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()

    def test_an_old_response_with_only_wins_still_renders(self):
        # A worker that predates this only ever knew about gold, so its `wins`
        # IS the gold count — the other two are honestly zero, not missing.
        fn = self.app[self.app.index("function podiumCounts(row)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("return { gold: row?.wins || 0, silver: 0, bronze: 0 };", fn)
        self.assertIn("gold: podiums.gold || 0", fn)

    def test_rows_carry_no_medal_tally_any_more(self):
        # v1.8.1: one line per member. The per-row medal line is gone; the
        # league's honours live once, in the trophy cabinet's board.
        self.assertNotIn("function medalLine(row)", self.app)
        self.assertNotIn('class="medals"', self.app)
        self.assertNotIn(".medal.is-none", self.css)
        self.assertNotIn(".medals {", self.css)

    def test_the_trophy_column_is_gone_and_pts_exact_remain(self):
        fn = self.app[self.app.index("function seasonTableHtml(state, isOwner)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("<th>Player</th>", fn)
        self.assertIn("<th>Pts</th>", fn)
        self.assertIn("Exact</th>", fn)
        self.assertNotIn("wins-col", fn)
        self.assertNotIn("medalLine", fn)
        self.assertIn('class="player-cell"', fn)
        # Scoped: .player-name is also a match-card class, so an unscoped rule
        # would restyle every fixture card on the Schedule.
        self.assertIn(".player-cell .player-name { display: block; }", self.css)

    def test_the_worker_derives_both_fields_from_one_pass(self):
        # `wins` has always been the gold count, so it is read off the medal
        # totals rather than walked a second time — running both aggregations
        # was the same season twice for the same answer.
        self.assertIn("const medals = computePodiumTotals(memberList, matchList, picks, slates, keyOf);", self.worker)
        self.assertIn("wins: medals[row.uid]?.gold || 0,", self.worker)
        state = self.worker[self.worker.index("async function state(env, url"):self.worker.index("async function settle(")]
        self.assertNotIn("computeRoundWins", state)
        self.assertIn("podiums: medals[row.uid] || { gold: 0, silver: 0, bronze: 0 },", self.worker)
        # One league-level pass, no per-member reads.
        logic = (ROOT / "worker/src/logic.js").read_text()
        fn = logic[logic.index("export function computePodiumTotals"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("for (const [period, all] of groupByPeriod(fixtures, keyOf))", fn)
        self.assertNotIn("kvGet", fn)


class MatesPicksTests(unittest.TestCase):
    """v1.6.5 Phase 1: the Mates' Picks matrix and the fixture-card reveal.
    Working spec v1.3.2 is the authority; these pin the parts of it that are
    claims about the source rather than about behaviour."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()
        cls.logic = (ROOT / "worker/src/logic.js").read_text()

    def test_the_segment_control_carries_two_labels(self):
        # v1.7.1: Weekly ▾ · Season. The third segment moved onto the card.
        toggle = self.app[self.app.index("function roundToggle()"):]
        toggle = toggle[:toggle.index("\n}")]
        for label in (">Weekly ▾<", ">Season<"):
            self.assertIn(label, toggle, label)
        self.assertNotIn(">Mates' Picks<", toggle)
        self.assertNotIn('data-round-tab="mates"', toggle)
        # The long labels are gone from the control itself. They survive in
        # prose about the dropdown, which is not a label.
        self.assertNotIn(">Weekly League", toggle)
        self.assertNotIn(">Season League", toggle)
        # And nowhere in the app is that segment still reachable.
        self.assertNotIn('data-round-tab="mates"', self.app)

    def test_the_feature_is_named_on_the_card_that_raises_it(self):
        # The whole-slate matrix is gone; the disclosure on each fixture row
        # is the single comparison path. v1.8.1 made the whole compact row that
        # disclosure, so the separate "Mates' picks" button under a settled
        # result is gone and the section names itself once it opens.
        row = self.app[self.app.index("function pickRow(slot, { expanded, sheet = false })"):]
        row = row[:row.index("\n}\n")]
        self.assertNotIn("pick-row-disclose", row)
        self.assertIn('data-expand-pick="${escapeHTML(id)}"', row)
        body = self.app[self.app.index("function pickRowBody(match, editable)"):]
        body = body[:body.index("\n}")]
        self.assertIn("fixtureRevealSection(match)", body)
        section = self.app[self.app.index("function fixtureRevealSection(match)"):]
        section = section[:section.index("\n}")]
        self.assertIn("Mates' picks reveal at kick-off", section)
        self.assertIn("MATES_STATE_LINE[card.state]", section)
        for gone in ("matesMatrix", "matesHeader", "matesFixtureCard", "matesAwaitingSlate"):
            self.assertNotIn(gone, self.app, gone)

    def test_the_three_state_lines_are_the_spec_wording(self):
        lines = self.app[self.app.index("const MATES_STATE_LINE = {"):]
        lines = lines[:lines.index("\n};")]
        self.assertIn('locked: "Mates\' picks reveal at kick-off"', lines)
        self.assertIn('revealed: "Kicked off · Picks revealed"', lines)
        self.assertIn('settled: "Picks & points"', lines)
        # The unavailable sentence lives in the card body, not shouted in the
        # small-caps state line, which stays factual.
        self.assertIn('unavailable: "Kicked off"', lines)
        self.assertIn('const MATES_UNAVAILABLE = "Picks unavailable — refresh or update the app.";', self.app)
        for empty in ("Your pick is locked. Mates' picks reveal at kick-off.",
                      "No mate picks for this fixture."):
            self.assertIn(empty, self.app, empty)

    def test_no_live_scores_or_minutes_anywhere_in_the_feature(self):
        # §1, ruled 16 Aug: no in-play scores at any phase. A kicked-off,
        # unsettled fixture shows picks and nothing else.
        section = self.app[self.app.index("// --- Mates' picks, on the fixture card"):self.app.index("function leagueRevealsHtml")]
        for banned in ("minute", "'", "in-play", "liveScore"):
            if banned == "'":
                continue
            self.assertNotIn(banned, section.lower(), banned)
        points = self.app[self.app.index("function matesPointsCell(row, card)"):]
        points = points[:points.index("\n}")]
        self.assertIn('card.state !== "settled"', points, "points only after settlement")

    def test_the_server_gate_reads_the_clock_and_nothing_else(self):
        gate = self.logic[self.logic.index("export function buildRoundReveal("):]
        gate = gate[:gate.index("\n}")]
        self.assertIn("serverNow >= lockMs", gate)
        # The gate proper: everything above the line where predictions begin.
        # Read without comments, since prose about status is not a use of it.
        decision = re.sub(r"//[^\n]*", "", gate[:gate.index("if (!entry.revealed")])
        self.assertNotIn("matchLocked", decision, "§5: never the edit-lock rule")
        self.assertNotIn("status", decision, "nor the feed's status")
        self.assertNotIn("result", decision, "nor the result")
        # And a status can neither open the gate nor close it again: the void
        # branch sits below it and only removes the score and the points.
        self.assertIn("entry.result = result && !voided ? { p1: result.p1, p2: result.p2 } : null;", gate)
        # The one clock it may read, and its fail-closed answer.
        lock = self.logic[self.logic.index("export function fixtureLockMs(match)"):]
        lock = lock[:lock.index("\n}")]
        self.assertIn("Number.isFinite(parsed) ? parsed : null", lock)

    def test_the_server_captures_its_time_once_per_response(self):
        fn = self.worker[self.worker.index("async function state(env, url)"):]
        fn = fn[:fn.index("\nasync function")]
        self.assertIn("const serverNow = Date.now();", fn)
        # The round branch reads that one capture and never the clock again, so
        # every fixture in a response is gated against the same instant.
        branch = fn[fn.index("if (roundOnly) {"):fn.index("const slates = slateAware(league)")]
        self.assertNotIn("Date.now()", branch)
        self.assertIn("serverNow,", branch)

    def test_the_reveal_is_additive_and_never_breaks_an_old_client(self):
        fn = self.worker[self.worker.index("async function state(env, url)"):]
        fn = fn[:fn.index("\nasync function")]
        # Spread, so a viewer who is not a current member gets no field at all.
        # v1.9 build 38: the reveal is built for the cached week, and only a
        # current member is ever SENT it — serveRound strips it for everyone else.
        self.assertIn("const { reveal, ...open } = relabelNicks(body, nicks);", fn)
        self.assertIn("? json({ ...live, ...(reveal ? { reveal } : {}) }, 200, env,", fn)
        self.assertIn(": json(live, 200, env);", fn)
        self.assertIn("const viewerIsMember = !!viewer && memberList.some((member) => member.uid === viewer);", fn)
        # And never a rejection merely for arriving without a uid: the round
        # branch has no status other than the 200 it has always returned.
        branch = fn[fn.index("if (roundOnly) {"):fn.index("const slates = slateAware(league)")]
        self.assertNotIn("403", re.sub(r"//[^\n]*|/\*.*?\*/", "", branch, flags=re.S))
        self.assertIn("}, 200, env,", branch)

    def test_only_the_answer_carrying_picks_is_kept_from_shared_caches(self):
        fn = self.worker[self.worker.index("async function state(env, url)"):]
        fn = fn[:fn.index("\nasync function")]
        self.assertIn('return viewerIsMember\n        ? json({ ...live, ...(reveal ? { reveal } : {}) }, 200, env, { "cache-control": "private, no-store" })\n        : json(live, 200, env);', fn)

    def test_the_reveal_costs_no_additional_reads(self):
        fn = self.worker[self.worker.index("async function state(env, url)"):]
        fn = fn[:fn.index("\nasync function")]
        reveal = fn[fn.index("buildRoundReveal({"):]
        reveal = reveal[:reveal.index("})")]
        for read in ("kvGet", "allPicks", "await"):
            self.assertNotIn(read, reveal, f"{read} inside the reveal would be a new read")
        self.assertIn("picksByMatch: picks", reveal, "it reuses the scoring pass's picks")

    def test_the_reveal_keeps_its_own_state_apart_from_the_weekly_one(self):
        self.assertIn("let revealState = null;", self.app)
        self.assertIn("const revealPeriod = () => leagueState?.currentPeriod ?? null;", self.app)
        # One reader for the round My Picks needs, so there is one place the
        # week can come from: the league's CURRENT period, never the week the
        # Weekly tab happens to be browsing.
        self.assertNotIn("async function loadRevealState", self.app)
        loader = self.app[self.app.index("function ensurePicksRound()"):]
        loader = loader[:loader.index("\n}\n")]
        self.assertNotIn("selectedPeriod", loader)
        self.assertNotIn("roundState =", loader)
        self.assertIn("const period = picksPeriod();", loader)

    def test_freshness_is_bounded_and_never_polled(self):
        self.assertIn('document.addEventListener("visibilitychange"', self.app)
        fn = self.app[self.app.index("async function refreshRevealOnForeground()"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("if (Date.now() < revealLockHorizon) return;", fn)
        self.assertIn("revealLockHorizon = Infinity;", fn, "one crossing, one revalidation")
        # It watches the screen the reveal now lives on, not the League tab.
        self.assertIn('normaliseView(currentView) !== "picks"', fn)
        # The app's fixtures timer predates this feature and refreshes fixtures,
        # not picks. Mates' Picks adds no timer of its own. (v1.10 D adds one
        # more: the lock bar's countdown, which only edits the clock's text.)
        self.assertEqual(self.app.count("setInterval"), 2)
        ticker = self.app[self.app.index("function ensureLockTicker()"):]
        ticker = ticker[:ticker.index("\n}")]
        for banned in ("api(", "fetch(", "render(", "loadFixtures("):
            self.assertNotIn(banned, ticker)
        timer = self.app[self.app.index("setInterval(async () => {"):]
        self.assertIn("loadFixtures()", timer[:timer.index("}, 180000)")])
        section = self.app[self.app.index("// --- Mates' picks, on the fixture card"):self.app.index("function leagueRevealsHtml")]
        self.assertNotIn("setInterval", section)

    def test_every_member_is_listed_with_no_show_all(self):
        # Build 54 (Adam, 5 Dec): the reveal always lists every member; "Show all N" is gone.
        fn = self.app[self.app.index("function matesRowList(card)"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn("card.rows.map((row) => matesRow(row, card))", fn)
        for gone in ("Show all", "mates-more", "MATES_ROWS_SHOWN", "slice("):
            self.assertNotIn(gone, fn, gone)
        self.assertNotIn("data-mates-more", self.app)
        self.assertNotIn("MATES_ROWS_SHOWN", self.app)
        self.assertNotIn("nth-child(n+9)", self.css)

    def test_the_fixture_card_reveal_reads_only_what_is_already_loaded(self):
        fn = self.app[self.app.index("function fixtureRevealSection(match)"):]
        fn = fn[:fn.index("\n}")]
        for banned in ("await", "api(", "fetch", "loadMatesState"):
            self.assertNotIn(banned, fn, f"expanding a card must not {banned}")
        # It reads whatever current-round payload is already in hand, so an
        # expanded card reveals without a prior visit to Mates' Picks.
        self.assertIn("const state = currentRoundReveal();", fn)
        self.assertIn("state.reveal", fn)
        self.assertIn("locked in", fn, "the pre-kick-off anticipation line")
        self.assertIn("fixtureRevealSection(match)", self.app, "and the card actually calls it")

    def test_the_export_card_is_not_offered_from_this_view(self):
        # Phase 2. Offering the season card from under the matrix would be a
        # button that does something other than what the screen is about.
        fn = self.app[self.app.index("function shareCardState(surface = shareSurface())"):]
        fn = fn[:fn.index("\n}")]
        self.assertIn('if (!surface) return { ready: false, hidden: true, label: "" };', fn)

    def test_deferred_surfaces_are_absent(self):
        # §3.3 and §6: member-row expansion, historic Mates' Picks and the
        # export card are all deferred outright, not half-built.
        for absent in ("data-mates-member", "matesHistory", "matesExportCard", "drawMatesCard"):
            self.assertNotIn(absent, self.app, absent)

    def test_the_app_privacy_position_is_unchanged(self):
        # §5: picks are existing league-visible state; nothing new is collected
        # or transmitted, so the feature adds no outbound call of its own.
        section = self.app[self.app.index("// --- Mates' picks, on the fixture card"):self.app.index("function leagueRevealsHtml")]
        for banned in ("fetch(", "api(", "navigator.sendBeacon", "XMLHttpRequest"):
            self.assertNotIn(banned, section, banned)


class RecoveryOnboardingTests(unittest.TestCase):
    """v1.8 recovery onboarding: the one-time code moment after join/create."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.html = (ROOT / "index.html").read_text()

    def _fn(self, name):
        start = self.app.index(f"function {name}(")
        end = self.app.index("\n}", start) + 2
        return self.app[start:end]

    def test_join_shows_recovery_after_quick_pick(self):
        # v1.10 C7: the join opens Quick pick carrying the code; the recovery
        # moment is shown as Quick pick is left, before the screen it goes to.
        submit = self._fn("submitJoinSheet")
        self.assertIn("await startQuickPick(data.code, data.name, data.recovery || null);", submit)
        finish = self._fn("finishQuickPick")
        # v1.10: offered while OWED (a stored code, not yet acknowledged).
        self.assertIn("offerRecovery(() => {", finish)
        self.assertIn("navigateToView(destination);", finish)
        # v1.10 F: the alerts ask follows the recovery moment, inside its continuation.
        self.assertLess(finish.index("offerRecovery(() => {"), finish.index('scheduleReminderOffer("youre-in")'))
        offer = self._fn("offerRecovery")
        self.assertIn("openRecoveryOnboarding(localStorage.getItem(STORAGE.recovery), go);", offer)

    def test_create_shows_recovery(self):
        self.assertIn('openRecoveryOnboarding(response.recovery, null, "create")', self._fn("advanceWizard"))

    def test_open_only_displays_and_never_auto_copies(self):
        fn = self._fn("openRecoveryOnboarding")
        # Display-only: textContent, never innerHTML, and no clipboard on open.
        self.assertIn("codeEl.textContent = code", fn)
        self.assertNotIn("innerHTML", fn)
        self.assertNotIn("clipboard", fn)
        self.assertNotIn("writeText", fn)

    def test_copy_is_explicit_confirms_and_is_honest(self):
        fn = self._fn("copyRecovery")
        self.assertIn("navigator.clipboard.writeText(code)", fn)
        self.assertIn("Copied.", fn)
        self.assertIn("catch", fn)
        self.assertIn("Couldn't copy", fn)
        # Never clears the clipboard, and never writes an empty string.
        self.assertNotIn('writeText("")', fn)
        self.assertNotIn("writeText('')", fn)

    def test_copy_is_wired_only_to_the_explicit_tap(self):
        self.assertIn('if (event.target.closest("[data-recovery-copy]")) copyRecovery();', self.app)

    def test_continue_runs_once_then_clears(self):
        fn = self._fn("continueRecovery")
        # The stored callback is captured and cleared BEFORE it is run, so a
        # second close cannot run it again.
        self.assertIn("const go = recoveryContinue;", fn)
        self.assertIn("recoveryContinue = null;", fn)
        self.assertTrue(fn.index("recoveryContinue = null;") < fn.index("if (go) go();"))
        self.assertIn('document.getElementById("recoveryDialog").addEventListener("close"', self.app)

    def test_dialog_markup_has_code_copy_and_continue(self):
        dlg = self.html[self.html.index('<dialog id="recoveryDialog">'):
                        self.html.index("</dialog>", self.html.index('<dialog id="recoveryDialog">'))]
        self.assertIn('id="recoveryCode"', dlg)
        self.assertIn('data-recovery-copy', dlg)
        self.assertIn('id="recoveryCopied"', dlg)
        self.assertIn('data-recovery-continue', dlg)
        self.assertIn('value="continue"', dlg)

    def test_later_access_is_behind_the_profile_avatar(self):
        # The profile dialog carries the recovery panel...
        profile = self.html[self.html.index('<dialog id="profileDialog">'):
                            self.html.index("</dialog>", self.html.index('<dialog id="profileDialog">'))]
        self.assertIn('id="profileRecovery"', profile)
        self.assertIn('id="profileRecoveryCode"', profile)
        # v1.8.1: ...behind an explicit "View recovery code" tap. Opening the
        # avatar no longer reads the credential at all; the reveal does, as text.
        self.assertIn('data-profile-recovery-view>View recovery code</button>', profile)
        self.assertIn('data-profile-recovery-copy>Copy code</button>', profile)
        self.assertIn('data-profile-recovery-hide>Hide code</button>', profile)
        opener = self.app[self.app.index('document.getElementById("profileButton").addEventListener("click"'):]
        opener = opener[:opener.index("\n});")]
        self.assertNotIn("STORAGE.recovery", opener)
        self.assertIn("resetProfileRecovery();", opener)
        reveal = self._fn("revealProfileRecovery")
        self.assertIn('const rec = localStorage.getItem(STORAGE.recovery);', reveal)
        self.assertIn('codeEl.textContent = rec;', reveal)
        self.assertNotIn("innerHTML", reveal)
        self.assertNotIn("clipboard", reveal)

    def test_credential_is_never_on_a_league_screen(self):
        league = self._fn("leagueView")
        self.assertNotIn("STORAGE.recovery", league)
        self.assertNotIn("<code>${recovery}", league)
        self.assertNotIn("Your recovery code", league)

    def test_credential_is_never_in_diagnostics(self):
        diag = self._fn("diagnosticsText")
        self.assertNotIn("recovery", diag.lower())


class ManageLeaguesAndCreationTests(unittest.TestCase):
    """v1.8 §1 League-table-first + Manage leagues, §2 two-step creation."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()

    def _fn(self, name):
        start = self.app.index(f"function {name}(")
        end = self.app.index("\n}", start) + 2
        return self.app[start:end]

    def test_manage_surface_is_behind_a_labelled_entry(self):
        view = self._fn("leagueView")
        self.assertIn("data-manage-open", view)          # opens the surface
        self.assertIn("data-manage-close", view)         # back to the table
        self.assertIn("manage-panel", view)
        self.assertIn(">Manage leagues<", view)          # clearly labelled
        self.assertIn("let leagueManageOpen = false;", self.app)

    def test_table_card_carries_no_create_join_restore_or_admin(self):
        view = self._fn("leagueView")
        card = view[view.index('<section class="league-card">'):view.index("${inner}")]
        for behind in ("createLeagueCard", "data-join-league", "data-restore",
                       "leagueSettings", "data-delete-league"):
            self.assertNotIn(behind, card, behind)
        # host-selected fixtures stay with the table.
        self.assertIn("hostSlateControl(state)", card)

    def test_manage_open_close_handlers_exist(self):
        self.assertIn('event.target.closest("[data-manage-open]")', self.app)
        self.assertIn('event.target.closest("[data-manage-close]")', self.app)
        self.assertIn("leagueManageOpen = true;", self.app)
        self.assertIn("leagueManageOpen = false;", self.app)

    def test_two_step_creation_defaults_and_advanced(self):
        self.assertIn('const WIZARD_STEPS = ["details", "confirm", "share"];', self.app)
        self.assertIn("count: DEFAULT_FIXTURE_COUNT", self._fn("openWizard"))
        self.assertIn("const DEFAULT_FIXTURE_COUNT = 6;", self.app)
        confirm = self._fn("wizardStepConfirm")
        self.assertIn("Advanced settings", confirm)
        self.assertIn("data-count-step", confirm)
        self.assertLess(confirm.index("format-summary"), confirm.index("wizard-advanced"))

    def test_advanced_disclosure_state_is_synced(self):
        # Native <details> toggle is captured so a re-render keeps it as left.
        self.assertIn('event.target.matches?.("[data-wizard-advanced]")', self.app)
        self.assertIn("wizard.advancedOpen = event.target.open", self.app)
        self.assertIn(".wizard-advanced", self.css)
        self.assertIn(".format-summary", self.css)

    def test_creation_only_creates_on_the_confirm_step(self):
        adv = self._fn("advanceWizard")
        self.assertIn('if (wizard.step !== "confirm") {', adv)
        # recovery onboarding is surfaced after create, before the invite step.
        self.assertIn('openRecoveryOnboarding(response.recovery, null, "create")', adv)

    def test_invite_journey_is_not_routed_through_manage_or_creation(self):
        # The join sheet never toggles the management surface.
        self.assertNotIn("leagueManageOpen", self._fn("submitJoinSheet"))
        self.assertNotIn("leagueManageOpen", self._fn("openJoinSheet"))
        # Invite links still open the one-step sheet at launch.
        self.assertIn("if (joinInvite && API && !sheetOpen) openJoinSheet(joinInvite)", self.app)


class ContextualNotificationAskTests(unittest.TestCase):
    """v1.8 §4: the notification ask is contextual, one-time and opt-in only."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.worker = (ROOT / "worker/src/worker.js").read_text()

    def _fn(self, name):
        start = self.app.index(f"function {name}(")
        end = self.app.index("\n}", start) + 2
        return self.app[start:end]

    def test_launch_never_requests_permission(self):
        setup = self._fn("setupNativePushNotifications")
        self.assertNotIn("requestPermissions", setup)   # launch must not ask
        self.assertIn('permission.receive === "granted"', setup)  # only registers if already granted

    def test_the_only_permission_request_is_remind_me(self):
        # requestPermissions appears exactly twice in the whole client: in
        # requestReminders (the Remind me action) and, since v1.9 Slice 2, in
        # ensurePushPermission — reached only by ticking a Matchday alerts
        # switch (or its in-context Turn on), never at launch.
        self.assertEqual(self.app.count("requestPermissions"), 2)
        self.assertIn("requestPermissions", self._fn("requestReminders"))
        self.assertIn("requestPermissions", self._fn("ensurePushPermission"))
        self.assertEqual(self.app.count("ensurePushPermission("), 2)  # its definition + setAlertPref
        self.assertIn("ensurePushPermission()", self._fn("setAlertPref"))

    def test_ask_is_gated_native_prompt_and_at_most_once(self):
        fn = self._fn("maybeOfferReminders")
        self.assertIn('localStorage.getItem(notifyAskKey()) === "shown"', fn)  # at most once
        self.assertIn("isNativePlatform", fn)                                  # native only
        self.assertIn('permission.receive !== "prompt"', fn)                   # not granted/denied
        self.assertIn('localStorage.setItem(notifyAskKey(), "shown")', fn)     # marked on show
        # The check is wrapped so a native failure is quiet.
        self.assertIn("try { permission = await push.checkPermissions(); } catch { return; }", fn)

    def test_shown_flag_is_scoped_to_the_player_identity(self):
        # The flag key includes the uid, so a device restored to a different
        # account gets its own one-time ask (no cross-identity leak).
        self.assertIn("const notifyAskKey = () => `${STORAGE.notifyAsk}:${uid()}`;", self.app)
        # No un-scoped read/write of the bare key survives.
        for fn in ("maybeOfferReminders", "scheduleReminderOffer"):
            self.assertNotIn("STORAGE.notifyAsk)", self._fn(fn))

    def test_a_saved_prediction_triggers_the_offer_after_it_settles(self):
        save = self._fn("savePick")
        # Build 41 \u00b7 5: the success banner is gone; the card says "Pick saved".
        self.assertNotIn('setFlash("Pick saved.")', save)
        self.assertIn("scheduleReminderOffer();", save)
        # Still only after the save has landed: after the API call, not before.
        self.assertLess(save.index('await api("/pick"'), save.index("scheduleReminderOffer()"))
        self.assertIn("setTimeout(", self._fn("scheduleReminderOffer"))  # lets the save settle

    def test_dialog_offers_exactly_remind_me_and_not_now_and_is_labelled(self):
        dlg = self.html[self.html.index('<dialog id="notifyDialog"'):
                        self.html.index("</dialog>", self.html.index('<dialog id="notifyDialog"'))]
        self.assertIn("data-notify-allow", dlg)      # Remind me
        self.assertIn("data-notify-later", dlg)      # Not now
        self.assertIn("data-notify-dismiss", dlg)    # the ×
        self.assertIn("aria-labelledby", dlg)        # accessible name
        self.assertIn(">Remind me<", dlg)
        self.assertIn(">Not now<", dlg)

    def test_dismissal_behaves_like_not_now(self):
        # Only the allow control requests; later/dismiss just close.
        self.assertIn('event.target.closest("[data-notify-allow]")) { requestReminders();', self.app)
        self.assertIn('[data-notify-later], [data-notify-dismiss]', self.app)

    def test_profile_preferences_and_server_are_unchanged(self):
        # Existing per-competition prefs under Profile remain (v1.10 P1: as a row in Alerts).
        self.assertIn("function renderNotificationPrefs()", self.app)
        self.assertIn('id="alertCompetitions"', self.html)
        # No new notification endpoint or broadened type on the worker; the
        # client still posts only the existing push token.
        self.assertIn("/push-token", self.app)
        # No analytics / tracking / funnel added by this slice.
        for banned in ("analytics", "gtag", "sendBeacon", "funnel", "trackEvent"):
            self.assertNotIn(banned, self._fn("maybeOfferReminders"))
            self.assertNotIn(banned, self._fn("requestReminders"))


class AcquisitionAndRatingTests(unittest.TestCase):
    """v1.8 §6: aligned acquisition promise + restrained native rating request."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.manifest = (ROOT / "manifest.webmanifest").read_text()
        cls.readme = (ROOT / "README.md").read_text()
        cls.store_doc = (ROOT / "docs/appstore-v1.8-copy.md").read_text()

    def _fn(self, name):
        start = self.app.index(f"function {name}(")
        end = self.app.index("\n}", start) + 2
        return self.app[start:end]

    # --- the aligned promise --------------------------------------------------

    def test_all_surfaces_lead_with_the_same_promise(self):
        promise = "private weekly score-prediction game"
        onboarding = self._fn("onboardingState")
        for surface, text in (("onboarding", onboarding), ("manifest", self.manifest),
                              ("README", self.readme), ("app-store doc", self.store_doc)):
            self.assertIn(promise, text, f"{surface} must lead with the shared promise")
            self.assertIn("mates", text, surface)
        # Invitations are named on the outward-facing surfaces.
        for text in (self.manifest, self.readme, self.store_doc):
            self.assertTrue("invit" in text.lower())

    def test_promise_is_truthful_about_the_weekly_mechanics(self):
        # host-selected weekly fixtures, kick-off locks and league tables.
        doc = self.store_doc.lower()
        self.assertIn("host", doc)
        self.assertIn("kick-off", doc)
        self.assertIn("table", doc)

    def test_app_store_fields_are_within_apple_limits(self):
        import re
        limits = {
            "App name": 30,
            "Subtitle (≤30 chars)": 30,
            "Promotional text (≤170 chars)": 170,
            "Keywords (≤100 chars, comma-separated, neutral)": 100,
        }
        for label, lim in limits.items():
            m = re.search(r"## " + re.escape(label) + r"[^\n]*\n(.+?)(?=\n## |\Z)",
                          self.store_doc, re.S)
            self.assertIsNotNone(m, f"missing field: {label}")
            value = " ".join(m.group(1).split())   # single-line fields; promo may wrap
            self.assertLessEqual(len(value), lim,
                                 f"{label} is {len(value)} chars, over Apple's {lim}")

    def test_app_store_metadata_names_no_real_competition_club_or_broadcaster(self):
        blob = self.store_doc.lower()
        for banned in ("premier league", "epl", "champions league", "efl championship",
                       "bundesliga", "la liga", "serie a",
                       "arsenal", "chelsea", "liverpool", "tottenham", "man city",
                       "man united", "newcastle",
                       "sky sports", "tnt", "bbc", "amazon", "prime video", "itv"):
            self.assertNotIn(banned, blob, f"App Store copy must stay neutral: '{banned}'")
        # And it is explicitly a proposal, not published metadata.
        self.assertIn("DO NOT PUBLISH", self.store_doc)

    # --- the rating request ---------------------------------------------------

    def test_rating_key_is_scoped_to_identity_and_version(self):
        self.assertIn("const ratingAskedKey = () => `${STORAGE.ratingAsked}:${uid()}:${APP_BUILD}`;", self.app)

    def test_rating_is_only_offered_after_a_settled_participated_week(self):
        sched = self._fn("scheduleRoundReview")
        self.assertIn("!round.complete", sched)                 # fully settled only
        self.assertIn("participatedInRound(round)", sched)      # took part
        self.assertIn('localStorage.getItem(ratingAskedKey()) === "asked"', sched)  # at most once
        self.assertIn("setTimeout(", sched)                     # after the UI stabilises
        # The ONLY trigger is the settled-week render, gated on completeness.
        self.assertEqual(self.app.count("scheduleRoundReview(roundState)"), 1)
        self.assertIn("if (roundState && roundState.complete) scheduleRoundReview(roundState);", self.app)

    def test_rating_uses_native_bridge_and_is_quiet_and_honest(self):
        fn = self._fn("maybeRequestReview")
        self.assertIn("isNativePlatform", fn)                   # native only
        self.assertIn("InAppReview", fn)                        # Apple's native mechanism via the bridge
        self.assertIn("typeof review.requestReview !== \"function\"", fn)  # feature-detected
        self.assertIn("await review.requestReview()", fn)
        self.assertIn("catch { /* system-controlled; continue quietly */ }", fn)
        self.assertIn('localStorage.setItem(ratingAskedKey(), "asked")', fn)  # marked on attempt
        # No sentiment gate, no positive-ask, no claim it displayed.
        for banned in ("enjoy", "love", "positive", "happy", "5 star", "five star"):
            self.assertNotIn(banned, fn.lower())

    def test_rating_never_triggered_from_launch_join_create_or_predicting(self):
        for fn in ("savePick", "submitJoinSheet", "advanceWizard", "setupNativePushNotifications"):
            self.assertNotIn("scheduleRoundReview", self._fn(fn), fn)
            self.assertNotIn("maybeRequestReview", self._fn(fn), fn)

    def test_rating_adds_no_analytics_or_counters(self):
        for name in ("scheduleRoundReview", "maybeRequestReview", "participatedInRound"):
            fn = self._fn(name)
            for banned in ("analytics", "gtag", "sendBeacon", "funnel", "trackEvent", "counter"):
                self.assertNotIn(banned, fn.lower(), f"{name}: {banned}")


class Section7VisualRefinementTests(unittest.TestCase):
    """v1.8 §7: restrained visual hierarchy, icon language and accessibility."""

    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()
        cls.css = (ROOT / "styles.css").read_text()
        cls.html = (ROOT / "index.html").read_text()
        cls.pkg = (ROOT / "package.json").read_text()

    def test_consistent_line_icon_language_for_navigation(self):
        nav = self.html[self.html.index('<nav class="bottom-nav"'):self.html.index("</nav>")]
        self.assertEqual(nav.count('svg class="nav-icon"'), 4)   # one per tab (1.12: Home · League · My Picks · Rules)
        self.assertIn('stroke="currentColor"', nav)               # colour = state, not baked in
        self.assertNotIn("🔮", nav)
        self.assertNotIn("📋", nav)
        self.assertIn(".bottom-nav .nav-icon", self.css)

    def test_trophies_and_medals_are_reserved_for_achievement(self):
        # The decorative trophy is gone from navigation; medals remain only in
        # the podium vocabulary.
        nav = self.html[self.html.index('<nav class="bottom-nav"'):self.html.index("</nav>")]
        for glyph in ("🏆", "🥈", "🥉"):
            self.assertNotIn(glyph, nav, f"{glyph} used decoratively in nav")
        self.assertIn('PLACE_EMOJI', self.app)   # medals still exist for real placings

    def test_a_visible_keyboard_focus_ring_exists_globally(self):
        self.assertIn("button:focus-visible", self.css)
        self.assertIn("outline: 2px solid var(--purple);", self.css)

    def test_reduced_motion_is_respected(self):
        self.assertIn("@media (prefers-reduced-motion: reduce)", self.css)

    def test_movement_uses_a_non_colour_cue_not_colour_alone(self):
        fn = self.app[self.app.index("function weeklyMovementBadge("):]
        fn = fn[:fn.index("\n}")]
        for glyph in ("▲", "▼", "–"):
            self.assertIn(glyph, fn)                 # shape, not just colour
        self.assertIn('aria-label="Up ', fn)         # and a screen-reader cue
        self.assertIn('aria-label="No change"', fn)

    def test_typography_floor_and_touch_targets_preserved(self):
        # Nav buttons keep a comfortable height (touch target).
        self.assertIn(".bottom-nav button { height: 52px; min-height: 52px;", self.css)

    def test_no_external_design_dependency_added(self):
        # No CDN font/stylesheet/script in the shell, and no design library in deps.
        self.assertNotIn('href="https://fonts', self.html)
        self.assertNotIn("cdn.", self.html)
        for lib in ("tailwind", "bootstrap", "font-awesome", "fontawesome", "@fortawesome"):
            self.assertNotIn(lib, self.pkg.lower(), lib)

    def test_four_tabs_and_routes_preserved(self):
        # 1.11 (build 47): three tabs; Results folded into My Picks. 1.12: Home on the left.
        nav = self.html[self.html.index('<nav class="bottom-nav"'):self.html.index("</nav>")]
        self.assertEqual(nav.count("<button"), 4)
        self.assertLess(nav.index('data-view="home"'), nav.index('data-view="league"'))
        for view in ('data-view="league"', 'data-view="picks"', 'data-view="rules"'):
            self.assertIn(view, nav)
        self.assertNotIn('data-view="results"', nav)


if __name__ == "__main__":
    unittest.main()
