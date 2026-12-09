package main

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

const analyticsTestIndex = "<head>\n<!--umami-->\n<!--Google Analytics-->\n</head>"

func TestInjectAnalyticsEmitsOnlyInertConsentDescriptors(t *testing.T) {
	tests := []struct {
		name      string
		env       map[string]string
		wantParts []string
	}{
		{
			name:      "no analytics configured leaves only comment markers",
			env:       map[string]string{},
			wantParts: []string{"<head>\n<!--Umami-->\n<!--Google Analytics-->\n</head>"},
		},
		{
			name: "umami with default script url",
			env:  map[string]string{"UMAMI_WEBSITE_ID": "site-123"},
			wantParts: []string{
				`<script type="text/plain" data-tl-consent="analytics" data-tl-provider="umami" data-src="https://analytics.umami.is/script.js" data-website-id="site-123"></script><!--Umami-->` + "\n",
			},
		},
		{
			name: "google analytics",
			env:  map[string]string{"GOOGLE_ANALYTICS_ID": "G-ABC123"},
			wantParts: []string{
				`<script type="text/plain" data-tl-consent="analytics" data-tl-provider="ga" data-id="G-ABC123"></script><!--Google Analytics-->` + "\n",
			},
		},
		{
			name: "env values are html attribute escaped",
			env: map[string]string{
				"UMAMI_WEBSITE_ID":    `x"><script>alert(1)</script>`,
				"UMAMI_SCRIPT_URL":    `https://u.example/s.js?a=1&b="2"`,
				"GOOGLE_ANALYTICS_ID": `G-1'"><img src=x onerror=alert(1)>`,
			},
			wantParts: []string{
				`data-src="https://u.example/s.js?a=1&amp;b=&#34;2&#34;" data-website-id="x&#34;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"`,
				`data-id="G-1&#39;&#34;&gt;&lt;img src=x onerror=alert(1)&gt;"`,
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for _, key := range []string{"UMAMI_WEBSITE_ID", "UMAMI_SCRIPT_URL", "GOOGLE_ANALYTICS_ID"} {
				t.Setenv(key, tt.env[key])
			}
			original := indexPage
			t.Cleanup(func() { indexPage = original })
			indexPage = []byte(analyticsTestIndex)

			InjectUmamiAnalytics()
			InjectGoogleAnalytics()
			got := string(indexPage)

			for _, part := range tt.wantParts {
				assert.Contains(t, got, part)
			}
			assert.Equal(t, 1, strings.Count(got, "<!--Umami-->"))
			assert.Equal(t, 1, strings.Count(got, "<!--Google Analytics-->"))
			assert.NotContains(t, got, "<!--umami-->")
			// Every emitted script tag must be inert until consent is given.
			assert.Equal(t, strings.Count(got, "<script"), strings.Count(got, `<script type="text/plain"`))
			assert.NotContains(t, got, "googletagmanager.com")
		})
	}
}
