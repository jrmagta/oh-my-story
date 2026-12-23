package httpapi_test

import "testing"

// The model of dependency loops holds, and stops holding without the lock, with
// an isolation level that would make the lock useless, or with the map lock that
// used to deadlock. The real code is raced in TestDependencyRaces.
func TestDependencyLoopsModel(t *testing.T) {
	for config, broken := range map[string]string{
		"DependencyLoops.cfg": "",
		"NoDepsLock.cfg":      "NoLoops",
		"OneSnapshot.cfg":     "NoLoops",
		"MapsForUpdate.cfg":   "Deadlock",
	} {
		t.Run(config, func(t *testing.T) {
			t.Parallel()
			if got := tlc(t, "../store/DependencyLoops.model", "DependencyLoops.tla", config); got != broken {
				t.Errorf("found %q, want %q", got, broken)
			}
		})
	}
}
