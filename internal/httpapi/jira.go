package httpapi

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/jrmagta/oh-my-story/internal/jira"
	"github.com/jrmagta/oh-my-story/internal/store"
)

// jiraCheckTimeout bounds a Test connection, retries included.
const jiraCheckTimeout = 45 * time.Second

var customFieldID = regexp.MustCompile(`^customfield_[0-9]{1,18}$`)

// jiraSettings is what Settings → Jira shows: whether the server can hold a
// Jira token at all, and the workspace's connection if it has one.
type jiraSettings struct {
	Available  bool                  `json:"available"`
	Connection *store.JiraConnection `json:"connection"`
}

var errNoJiraKey = &apiError{http.StatusConflict, "conflict",
	"this server has no OMS_JIRA_ENCRYPTION_KEY, so it can't keep a Jira token; ask whoever runs it to set one"}

// jiraLimiter is the workspace's rate limit, shared by every request in this server.
func (s *Server) jiraLimiter(ws uuid.UUID) *jira.Limiter {
	l, _ := s.jiraLimits.LoadOrStore(ws, &jira.Limiter{})
	return l.(*jira.Limiter)
}

func (s *Server) jiraTest(ctx context.Context, ws uuid.UUID, base, token string, overrides jira.FieldIDs) jira.Check {
	ctx, cancel := context.WithTimeout(ctx, jiraCheckTimeout)
	defer cancel()
	return jira.Test(ctx, jira.New(base, token, s.jiraLimiter(ws)), overrides)
}

func (s *Server) getJira(q mapRequest) (int, any, error) {
	out := jiraSettings{Available: s.sealer != nil}
	c, err := s.store.JiraConnection(q.r.Context(), q.ws)
	switch {
	case err == nil:
		out.Connection = &c
	case !errors.Is(err, store.ErrNotFound):
		return 0, nil, err
	}
	return http.StatusOK, out, nil
}

// putJira saves the connection and tests it. The token may be left out to
// keep the saved one, unless the URL changes: a saved token only goes to the
// server it was given for.
func (s *Server) putJira(q mapRequest) (int, any, error) {
	if s.sealer == nil {
		return 0, nil, errNoJiraKey
	}
	var in struct {
		BaseURL        string
		Token          *string
		FieldOverrides *jira.FieldIDs
	}
	if err := q.read(&in); err != nil {
		return 0, nil, err
	}
	base, err := jira.ParseBaseURL(in.BaseURL)
	if err != nil {
		return 0, nil, errBadRequest(err.Error())
	}
	ctx := q.r.Context()
	old, err := s.store.JiraConnection(ctx, q.ws)
	exists := err == nil
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return 0, nil, err
	}

	var token string
	var sealed []byte
	bound := q.ws[:]
	switch {
	case in.Token != nil && strings.TrimSpace(*in.Token) != "":
		token = strings.TrimSpace(*in.Token)
		if len(token) > 1024 || strings.ContainsAny(token, " \t\r\n") {
			return 0, nil, errBadRequest("that doesn't look like a Jira personal access token")
		}
		sealed = s.sealer.Seal(token, bound)
	case !exists:
		return 0, nil, errBadRequest("token is required: a personal access token for Jira's service account")
	case old.BaseURL != base:
		return 0, nil, errBadRequest("enter the token again to use it with a different Jira URL")
	default:
		if token, err = s.sealer.Open(old.TokenSealed, bound); err != nil {
			return 0, nil, errBadRequest(err.Error())
		}
		sealed = old.TokenSealed
	}

	overrides := old.FieldOverrides
	if in.FieldOverrides != nil {
		overrides = *in.FieldOverrides
		for _, id := range []*string{&overrides.EpicName, &overrides.ParentLink, &overrides.StoryPoints} {
			*id = strings.TrimSpace(*id)
			if *id != "" && !customFieldID.MatchString(*id) {
				return 0, nil, errBadRequest("field overrides must be custom field ids such as customfield_10102")
			}
		}
	}

	check := s.jiraTest(ctx, q.ws, base, token, overrides)
	c, err := s.store.SaveJiraConnection(ctx, q.user, q.ws, base, sealed, overrides, check)
	if err != nil {
		return 0, nil, err
	}
	return http.StatusOK, jiraSettings{Available: true, Connection: &c}, nil
}

// testJira runs Test connection again with the saved settings.
func (s *Server) testJira(q mapRequest) (int, any, error) {
	if s.sealer == nil {
		return 0, nil, errNoJiraKey
	}
	ctx := q.r.Context()
	c, err := s.store.JiraConnection(ctx, q.ws)
	if err != nil {
		return 0, nil, err
	}
	var check jira.Check
	if token, err := s.sealer.Open(c.TokenSealed, q.ws[:]); err != nil {
		check = jira.Failed(err)
	} else {
		check = s.jiraTest(ctx, q.ws, c.BaseURL, token, c.FieldOverrides)
	}
	if c, err = s.store.SetJiraCheck(ctx, q.ws, check); err != nil {
		return 0, nil, err
	}
	return http.StatusOK, jiraSettings{Available: true, Connection: &c}, nil
}

func (s *Server) deleteJira(q mapRequest) (int, any, error) {
	return 0, nil, s.store.DeleteJiraConnection(q.r.Context(), q.ws)
}
