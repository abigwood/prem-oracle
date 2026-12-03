import XCTest

final class Taps: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.abigwood.premoracle")
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    /// Launch the permission-asking variant and press Allow on the system alert.
    func testAllow() throws {
        app.launch()
        let allow = springboard.buttons["Allow"]
        XCTAssertTrue(allow.waitForExistence(timeout: 15), "no permission alert")
        allow.tap()
        sleep(2)
    }

    /// Put the app in the background (home), leaving it suspended, not killed.
    func testHome() throws {
        app.activate()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(4)
        print("STATE after home:", app.state.rawValue)
    }

    /// Bring the app back to the foreground from the home screen.
    func testForeground() throws {
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        sleep(3)
    }

    /// Open Notification Centre and tap the Prem Oracle notification.
    func testTapNotification() throws {
        XCUIDevice.shared.press(.home)
        sleep(1)
        let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.001))
        let mid = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.6))
        top.press(forDuration: 0.1, thenDragTo: mid)
        sleep(2)
        let note = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'Kick-off soon'")).firstMatch
        if note.waitForExistence(timeout: 5) { print("TAP by element"); note.tap() }
        else { print("TAP by position"); springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.815)).tap() }
        // A grouped stack expands on the first tap; the second opens the newest.
        for attempt in 1...3 {
            if app.wait(for: .runningForeground, timeout: 4) { print("OPENED after tap", attempt); break }
            let item = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'Kick-off soon'")).firstMatch
            if item.exists { print("TAP again", attempt); item.tap() }
        }
        let screen = XCUIScreen.main.screenshot()
        let shot = XCTAttachment(screenshot: screen); shot.lifetime = .keepAlways; add(shot)
        XCTAssertEqual(app.state, .runningForeground, "app did not open")
        sleep(4)
    }

    /// Go to the home screen, wait for the push banner the shell sends, tap it.
    func testTapBanner() throws {
        XCUIDevice.shared.press(.home)
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'Kick-off soon'")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 60), "no banner")
        print("BANNER frame", banner.frame)
        banner.tap()
        sleep(8)
    }

    /// Home screen; wait for the banner carrying this run's token; tap its centre.
    func testTapToken() throws {
        let token = try String(contentsOfFile: "/private/tmp/claude-501/-Users-ab80ops-prem-oracle/57df55cf-02e3-4a7f-97df-5fe513c885d7/scratchpad/token.txt", encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        XCUIDevice.shared.press(.home)
        let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", token)).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 90), "no banner for \(token)")
        let f = banner.frame
        print("BANNER", token, f)
        springboard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: f.midX, dy: f.midY)).tap()
        sleep(10)
    }

    /// Profile > Matchday alerts > tick "Mates' picks revealed"; press Allow on the iOS prompt.
    func testEnableReveal() throws {
        app.launch()
        sleep(8)
        let avatar = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'profile' OR label == 'S'")).firstMatch
        if avatar.waitForExistence(timeout: 5) { avatar.tap() } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.105)).tap() }
        sleep(3)
        let box = app.switches.matching(NSPredicate(format: "label CONTAINS[c] 'picks revealed'")).firstMatch
        let alt = app.checkBoxes.matching(NSPredicate(format: "label CONTAINS[c] 'picks revealed'")).firstMatch
        let any = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] 'picks revealed'")).firstMatch
        if box.waitForExistence(timeout: 3) { box.tap() } else if alt.exists { alt.tap() } else { XCTAssertTrue(any.waitForExistence(timeout: 5), "no switch"); any.tap() }
        let allow = springboard.buttons["Allow"]
        XCTAssertTrue(allow.waitForExistence(timeout: 15), "no permission alert")
        allow.tap()
        sleep(3)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.lifetime = .keepAlways; add(shot)
    }

    /// App Store shoot: League tab, then the Season segment, in the running app.
    func testSeasonTab() throws {
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let league = app.buttons.matching(NSPredicate(format: "label == 'League'")).firstMatch
        XCTAssertTrue(league.waitForExistence(timeout: 10), "no League tab")
        league.tap()
        sleep(3)
        let season = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Season'")).firstMatch
        XCTAssertTrue(season.waitForExistence(timeout: 10), "no Season segment")
        season.tap()
        sleep(4)
    }

    /// App Store shoot: on the reveal hub, open the LAST league's card (Bragging Rights FC).
    func testRevealCardBR() throws {
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let sees = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'See' OR label CONTAINS 'Bragging Rights FC'"))
        XCTAssertTrue(sees.firstMatch.waitForExistence(timeout: 10), "no See buttons")
        let all = sees.allElementsBoundByIndex.filter { $0.isHittable && $0.frame.height > 20 }
        print("SEE candidates:", all.map { "\($0.label) \($0.frame)" })
        let target = all.max(by: { $0.frame.minY < $1.frame.minY })!
        target.tap()
        sleep(4)
    }

    /// App Store shoot: one tap at a normalised point read from tap.txt ("x y").
    func testTapAt() throws {
        let raw = try String(contentsOfFile: "/private/tmp/claude-501/-Users-ab80ops-prem-oracle/57df55cf-02e3-4a7f-97df-5fe513c885d7/scratchpad/tap.txt", encoding: .utf8)
        let xy = raw.split(separator: " ").compactMap { Double($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        app.coordinate(withNormalizedOffset: CGVector(dx: xy[0], dy: xy[1])).tap()
        sleep(4)
    }

    /// App Store shoot: one slow drag from y0 to y1 (normalised) read from drag.txt ("y0 y1").
    func testDrag() throws {
        let raw = try String(contentsOfFile: "/private/tmp/claude-501/-Users-ab80ops-prem-oracle/57df55cf-02e3-4a7f-97df-5fe513c885d7/scratchpad/drag.txt", encoding: .utf8)
        let ys = raw.split(separator: " ").compactMap { Double($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.08, dy: ys[0]))
        let to = app.coordinate(withNormalizedOffset: CGVector(dx: 0.08, dy: ys[1]))
        from.press(forDuration: 0.05, thenDragTo: to, withVelocity: 300, thenHoldForDuration: 0.6)
        sleep(2)
    }
}
