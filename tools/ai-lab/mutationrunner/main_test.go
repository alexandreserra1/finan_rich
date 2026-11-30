package main

import "testing"

func TestDiagnosticoExigeFalhaNovaEmTesteAntesVerde(t *testing.T) {
	baseline := "mensagem do compilador\n" + `{"Action":"pass","Test":"TestAlvo/caso"}` + "\n" + `{"Action":"fail","Test":"TestOutro"}`
	passed := passedTests(baseline)
	for _, test := range []struct {
		name, output string
		want         bool
	}{
		{"falha nova", `{"Action":"fail","Test":"TestAlvo/caso"}`, true},
		{"falha antiga", `{"Action":"fail","Test":"TestOutro"}`, false},
		{"pacote falhou", `{"Action":"fail","Package":"pacote"}`, false},
		{"falha de compilação", "[build failed]", false},
		{"limite sem teste", "", false},
		{"teste continua verde", `{"Action":"pass","Test":"TestAlvo/caso"}`, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := newFailures(test.output, passed); got != test.want {
				t.Fatalf("falha nova = %v; esperado %v", got, test.want)
			}
		})
	}
}
