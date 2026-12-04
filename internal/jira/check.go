package jira

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"
)

// FieldIDs are the custom fields the sync needs, by role. An empty id is not set.
type FieldIDs struct {
	EpicName    string `json:"epicName"`
	ParentLink  string `json:"parentLink"`
	StoryPoints string `json:"storyPoints"`
}

// FieldRef is the field used for one role, and whether an admin chose it.
type FieldRef struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Overridden bool   `json:"overridden"`
}

// Fields are the fields in use; nil where none was found or set.
type Fields struct {
	EpicName    *FieldRef `json:"epicName"`
	ParentLink  *FieldRef `json:"parentLink"`
	StoryPoints *FieldRef `json:"storyPoints"`
}

// IssueTypes says whether the issue types the sync creates exist.
type IssueTypes struct {
	Initiative bool `json:"initiative"`
	Epic       bool `json:"epic"`
}

// Check is the outcome of testing a connection. OK means Jira accepted the
// token; Warnings list what later phases will need and is missing.
type Check struct {
	CheckedAt  time.Time   `json:"checkedAt"`
	OK         bool        `json:"ok"`
	Error      string      `json:"error"`
	Server     *ServerInfo `json:"server"`
	User       *User       `json:"user"`
	Fields     *Fields     `json:"fields"`
	IssueTypes *IssueTypes `json:"issueTypes"`
	Warnings   []string    `json:"warnings"`
}

// Failed is a Check that stopped at err.
func Failed(err error) Check {
	return Check{CheckedAt: time.Now().UTC(), Error: err.Error(), Warnings: []string{}}
}

// The plugin types Jira Software and Advanced Roadmaps give their fields.
const (
	epicNameType   = "com.pyxis.greenhopper.jira:gh-epic-label"
	parentLinkType = "com.atlassian.jpo:jpo-custom-field-parent"
	jswPointsType  = "com.pyxis.greenhopper.jira:jsw-story-points"
)

// Test reads who the token belongs to, the server's version, its fields and
// issue types. overrides replace the fields found for each role.
func Test(ctx context.Context, c *Client, overrides FieldIDs) Check {
	info, err := c.ServerInfo(ctx)
	if err != nil {
		return Failed(err)
	}
	// serverInfo answers without a token, so myself is what proves it works.
	me, err := c.Myself(ctx)
	if err != nil {
		return Failed(err)
	}
	fields, err := c.Fields(ctx)
	if err != nil {
		return Failed(err)
	}
	types, err := c.IssueTypes(ctx)
	if err != nil {
		return Failed(err)
	}

	ch := Check{CheckedAt: time.Now().UTC(), OK: true, Server: &info, User: &me, Warnings: []string{}}
	warn := func(f string, a ...any) { ch.Warnings = append(ch.Warnings, fmt.Sprintf(f, a...)) }
	if major, _, _ := strings.Cut(info.Version, "."); major != "10" {
		warn("Jira %s: the sync is built for Jira Data Center 10", info.Version)
	}

	pick := func(label, override string, find func(Field) bool) *FieldRef {
		if override != "" {
			i := slices.IndexFunc(fields, func(f Field) bool { return f.ID == override })
			if i < 0 {
				warn("%s is set to %s, which isn't a field in this Jira", label, override)
				return &FieldRef{ID: override, Overridden: true}
			}
			return &FieldRef{ID: override, Name: fields[i].Name, Overridden: true}
		}
		if i := slices.IndexFunc(fields, find); i >= 0 {
			return &FieldRef{ID: fields[i].ID, Name: fields[i].Name}
		}
		return nil
	}
	ch.Fields = &Fields{
		EpicName:   pick("Epic Name", overrides.EpicName, func(f Field) bool { return f.Schema.Custom == epicNameType }),
		ParentLink: pick("Parent Link", overrides.ParentLink, func(f Field) bool { return f.Schema.Custom == parentLinkType }),
		StoryPoints: pick("Story Points", overrides.StoryPoints, func(f Field) bool {
			return f.Custom && strings.EqualFold(f.Name, "Story Points")
		}),
	}
	if ch.Fields.StoryPoints == nil {
		ch.Fields.StoryPoints = pick("Story Points", "", func(f Field) bool { return f.Schema.Custom == jswPointsType })
	}
	if ch.Fields.EpicName == nil {
		warn("No Epic Name field: Jira Software is needed to create Epics")
	}
	if ch.Fields.ParentLink == nil {
		warn("No Parent Link field: Advanced Roadmaps is needed to put Epics under Initiatives")
	}
	if ch.Fields.StoryPoints == nil {
		warn("No Story Points field: estimates will stay on the map")
	}

	has := func(name string) bool {
		return slices.ContainsFunc(types, func(t IssueType) bool { return !t.Subtask && strings.EqualFold(t.Name, name) })
	}
	ch.IssueTypes = &IssueTypes{Initiative: has("Initiative"), Epic: has("Epic")}
	if !ch.IssueTypes.Initiative {
		warn("No Initiative issue type: activities are synced as Initiatives")
	}
	if !ch.IssueTypes.Epic {
		warn("No Epic issue type: steps are synced as Epics")
	}
	return ch
}
