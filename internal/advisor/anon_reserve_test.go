package advisor

import (
	"testing"

	"github.com/alexandreserra1/finan_rich/internal/domain"
)

// A reserva se reconhece pelo nome da meta, e a IA de fora recebe "Meta N" no lugar dele: o que está
// guardado tem de continuar contando, sem o nome real sair do aparelho.
func TestApelidoDaMetaNaoApagaAReservaGuardada(test *testing.T) {
	l := reservaLedger(400, 40000, 150000)
	l.Goals = append(l.Goals, domain.Goal{Meta: domain.Meta{ID: "via", UpdatedAt: 1}, Name: "Viagem da Ana", TargetCents: 500000, SavedCents: 90000, StartDate: "2026-01-01"})
	hidden, _ := Anonymize(l)
	for _, g := range hidden.Goals {
		if g.Name != "Meta 1" && g.Name != "Meta 2" {
			test.Fatalf("nome real na meta enviada: %q", g.Name)
		}
	}
	local, remote := BuildFacts(l, reservaDia).Plan, BuildFacts(hidden, reservaDia).Plan
	if local.StarterSavedCents != 150000 || remote.StarterSavedCents != local.StarterSavedCents {
		test.Fatalf("guardado na reserva: no aparelho %d, com apelidos %d; esperado 150000 nos dois", local.StarterSavedCents, remote.StarterSavedCents)
	}
}
