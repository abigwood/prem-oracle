#!/bin/zsh
# v1.10 F: allow notifications for the test install and PROVE iOS recorded it.
# testAllow can report success while its tap is swallowed by the alert's entry
# animation (seen in the first F run: the app stayed "Not determined" and no
# closed-app banner could show). So: press Allow, then read iOS's own record
# (authorized.py); repeat up to 3 times; fail loudly if it never takes.
D=${0:A:h}; U=${SIM_UDID:-14EFCD15-CC71-46C3-A760-D87616401EE6}; R=${TAPS_XCTESTRUN:?}
for i in 1 2 3; do
  xcodebuild test-without-building -xctestrun $R -destination "platform=iOS Simulator,id=$U" -only-testing:Taps/Taps/testAllow 2>&1 | grep -E "Test Case.*(passed|failed)"
  sleep 3
  if python3 $D/authorized.py $U; then echo "allowed on attempt $i"; exit 0; fi
  xcrun simctl terminate $U com.abigwood.premoracle 2>/dev/null; sleep 2
done
echo "FAILED: iOS never recorded the app as authorized"; exit 1
