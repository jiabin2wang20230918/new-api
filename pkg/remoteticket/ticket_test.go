package remoteticket

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// testSeedKey is a deterministic test-only key (seed bytes 0..31).
func testSeedKey() ed25519.PrivateKey {
	seed := make([]byte, ed25519.SeedSize)
	for i := range seed {
		seed[i] = byte(i)
	}
	return ed25519.NewKeyFromSeed(seed)
}

// The expected tickets were produced by tokenlink-remote's ticket.Sign with
// the same key and claims, so a match proves byte-level compatibility.
func TestSignMatchesGatewayGoldenVectors(t *testing.T) {
	priv := testSeedKey()
	cases := []struct {
		name   string
		claims Claims
		want   string
	}{
		{
			name:   "new with aud and tok",
			claims: Claims{Iss: "tokenlink", Aud: "tl-sessiongw", Sub: "42", Tok: "7", Board: "board-01", SID: "rs_AAECAwQFBgcICQoL", Mode: ModeNew, Perm: PermRW, Iat: 1765411200, Exp: 1765411260, Jti: "AAECAwQFBgcICQoLDA0ODw"},
			want:   "eyJpc3MiOiJ0b2tlbmxpbmsiLCJhdWQiOiJ0bC1zZXNzaW9uZ3ciLCJzdWIiOiI0MiIsInRvayI6IjciLCJib2FyZCI6ImJvYXJkLTAxIiwic2lkIjoicnNfQUFFQ0F3UUZCZ2NJQ1FvTCIsIm1vZGUiOiJuZXciLCJwZXJtIjoicnciLCJpYXQiOjE3NjU0MTEyMDAsImV4cCI6MTc2NTQxMTI2MCwianRpIjoiQUFFQ0F3UUZCZ2NJQ1FvTERBME9EdyJ9.dEJWWw-LqnSrtplWbgEn59SgfPBYeyOXwx_HBg8oN-zsbiERA1AyxlVAtsWAWkDr2Ei1xL72ll3U93vLrEqrDA",
		},
		{
			name:   "attach without optional fields",
			claims: Claims{Iss: "tokenlink", Sub: "42", Board: "board-01", SID: "rs_AAECAwQFBgcICQoL", Mode: ModeAttach, Perm: PermRW, Iat: 1765411200, Exp: 1765411230, Jti: "jti-2"},
			want:   "eyJpc3MiOiJ0b2tlbmxpbmsiLCJzdWIiOiI0MiIsImJvYXJkIjoiYm9hcmQtMDEiLCJzaWQiOiJyc19BQUVDQXdRRkJnY0lDUW9MIiwibW9kZSI6ImF0dGFjaCIsInBlcm0iOiJydyIsImlhdCI6MTc2NTQxMTIwMCwiZXhwIjoxNzY1NDExMjMwLCJqdGkiOiJqdGktMiJ9.cobTl6hMr3QThLw-7qoekqlFxy_Y8tuo9qC--foNAy709OO5SMg-1aEl2cekriIQEDJpxdIZXaDXVDoi9ENKBQ",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Sign(priv, tc.claims)
			require.NoError(t, err)
			assert.Equal(t, tc.want, got)
			claims, err := verifyLikeGateway(priv.Public().(ed25519.PublicKey), got, "tokenlink", tc.claims.Aud)
			require.NoError(t, err)
			assert.Equal(t, tc.claims, *claims)
		})
	}
}

func TestSignRejectsClaimsTheGatewayWouldRefuse(t *testing.T) {
	priv := testSeedKey()
	valid := Claims{Iss: "tokenlink", Sub: "1", Board: "b", SID: "rs_x", Mode: ModeNew, Perm: PermRW, Iat: 100, Exp: 160, Jti: "j"}
	for name, mutate := range map[string]func(*Claims){
		"missing sub":     func(c *Claims) { c.Sub = "" },
		"missing board":   func(c *Claims) { c.Board = "" },
		"missing sid":     func(c *Claims) { c.SID = "" },
		"missing jti":     func(c *Claims) { c.Jti = "" },
		"bad mode":        func(c *Claims) { c.Mode = "spectate" },
		"bad perm":        func(c *Claims) { c.Perm = "ro" },
		"exp before iat":  func(c *Claims) { c.Exp = c.Iat },
		"lifetime > 60 s": func(c *Claims) { c.Exp = c.Iat + 61 },
		"runtime path":    func(c *Claims) { c.Runtime = "/root/.local/bin/agy" },
		"runtime unknown": func(c *Claims) { c.Runtime = "bash" },
	} {
		t.Run(name, func(t *testing.T) {
			c := valid
			mutate(&c)
			_, err := Sign(priv, c)
			assert.ErrorIs(t, err, ErrInvalidClaims)
		})
	}
	_, err := Sign(nil, valid)
	assert.ErrorIs(t, err, ErrInvalidKey)
}

func TestParsePrivateKeyPEMAndPublicKeyExport(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	der, err := x509.MarshalPKCS8PrivateKey(priv)
	require.NoError(t, err)
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})

	parsed, err := ParsePrivateKeyPEM(pemBytes)
	require.NoError(t, err)
	assert.True(t, priv.Equal(parsed))
	assert.Equal(t, base64.StdEncoding.EncodeToString(pub), EncodePublicKey(parsed))

	for name, input := range map[string][]byte{
		"empty":         nil,
		"not pem":       []byte("not a key"),
		"wrong type":    pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}),
		"garbage pkcs8": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: []byte{1, 2, 3}}),
	} {
		_, err := ParsePrivateKeyPEM(input)
		assert.ErrorIs(t, err, ErrInvalidKey, name)
	}
}

func TestSessionIDShape(t *testing.T) {
	sid := NewSessionID()
	assert.True(t, strings.HasPrefix(sid, "rs_"))
	assert.True(t, IsSessionID(sid))
	assert.NotEqual(t, sid, NewSessionID())
	for _, bad := range []string{"", "rs_", "xs_abc", "rs_a b", "rs_" + strings.Repeat("A", 65)} {
		assert.False(t, IsSessionID(bad), bad)
	}
}

// verifyLikeGateway ports the signature and claim checks of the gateway's
// ticket.Verifier (time checks excluded) so the tests exercise the same
// acceptance rules without importing the gateway module.
func verifyLikeGateway(pub ed25519.PublicKey, tok, issuer, audience string) (*Claims, error) {
	payload, sigText, ok := strings.Cut(tok, ".")
	if !ok || payload == "" || sigText == "" || strings.Contains(sigText, ".") {
		return nil, ErrInvalidClaims
	}
	sig, err := b64.DecodeString(sigText)
	if err != nil || len(sig) != ed25519.SignatureSize || !ed25519.Verify(pub, []byte(payload), sig) {
		return nil, ErrInvalidKey
	}
	body, err := b64.DecodeString(payload)
	if err != nil {
		return nil, ErrInvalidClaims
	}
	var c Claims
	if err := common.Unmarshal(body, &c); err != nil {
		return nil, err
	}
	if c.Iss != issuer || (audience != "" && c.Aud != audience) || c.Sub == "" || c.Board == "" || c.SID == "" || c.Jti == "" ||
		(c.Mode != ModeNew && c.Mode != ModeAttach) || c.Perm != PermRW || !ValidRuntime(c.Runtime) || c.Exp <= c.Iat || c.Exp-c.Iat > int64(MaxLifetime.Seconds()) {
		return nil, ErrInvalidClaims
	}
	return &c, nil
}
