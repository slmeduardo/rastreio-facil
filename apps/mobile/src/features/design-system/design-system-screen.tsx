import { router, useCanGoBack } from "expo-router";
import { type ReactNode, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Card } from "@/components/card";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { CodeChips } from "@/components/ui/code-chips";
import { CodeInput } from "@/components/ui/code-input";
import { Dialog } from "@/components/ui/dialog";
import { FilterChips } from "@/components/ui/filter-chips";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { RouteStrip } from "@/components/ui/route-strip";
import { StepBar } from "@/components/ui/step-bar";
import { TabBar, TabBarButton } from "@/components/ui/tab-bar";
import { Totem } from "@/components/ui/totem";
import { colors, FORM_MAX_WIDTH, palette, radius, spacing, type } from "@/theme";

const DEMO_TABS = [
  { icon: "home", label: "Carga" },
  { icon: "wallet", label: "Carteira" },
  { icon: "user", label: "Conta" },
] as const;

const DEMO_FILTERS = [
  { id: "all", label: "Todas" },
  { id: "awaiting_payment", label: "Aguardando Pix" },
  { id: "waiting_driver", label: "Esperando motorista" },
  { id: "tracking", label: "Em rastreio" },
] as const;

const SWATCHES: readonly [string, string][] = [
  ["Grafite de Cobertura", palette.graphite],
  ["Grafite Claro", palette.graphiteLight],
  ["Âmbar de Totem", palette.amber],
  ["Pátio", palette.ground],
  ["Branco", palette.surface],
  ["Asfalto Claro", palette.line],
  ["Cinza de Placa", palette.muted],
  ["Névoa", palette.fog],
  ["Entregue", palette.success],
  ["Erro", palette.danger],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing.md - 4 }}>
      <Text style={[type.title, { color: colors.label }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * Dev-only gallery of the "Luz de Posto" tokens and base components (roadmap, part 01). Sample
 * data only; the real screens arrive in parts 02 to 05.
 */
export function DesignSystemScreen() {
  const [tab, setTab] = useState(0);
  const [filter, setFilter] = useState("all");
  const [code, setCode] = useState("K7PM4QXR9TWD");
  const [dialogOpen, setDialogOpen] = useState(false);
  const canGoBack = useCanGoBack();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Design system"
        subtitle="LUZ DE POSTO · SÓ EM DEV"
        onBack={canGoBack ? () => router.back() : undefined}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          gap: spacing.xl,
          width: "100%",
          maxWidth: FORM_MAX_WIDTH + 140,
          alignSelf: "center",
        }}
      >
        <Section title="Cores">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            {SWATCHES.map(([name, hex]) => (
              <View key={name} style={{ width: 104, gap: spacing.xs }}>
                <View
                  style={{
                    height: 52,
                    borderRadius: radius.md,
                    backgroundColor: hex,
                    borderWidth: 1,
                    borderColor: colors.separator,
                  }}
                />
                <Text style={[type.caption, { color: colors.label, fontWeight: "700" }]}>
                  {name}
                </Text>
                <Text style={[type.caption, { color: colors.secondaryLabel }]}>{hex}</Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Tipografia">
          <Card>
            <Text style={[type.title, { color: colors.label }]}>Cargas ativas</Text>
            <Text style={[type.route, { color: colors.label }]}>São Paulo → Curitiba</Text>
            <Text style={[type.callout, { color: colors.secondaryLabel }]}>
              Ricardo · em rastreio
            </Text>
            <Text style={[type.code, { color: colors.secondaryLabel }]}>K7PM 4QXR 9TWD</Text>
            <Text style={[type.listNumber, { color: colors.label }]}>152 km</Text>
          </Card>
        </Section>

        <Section title="Botões">
          <Button label="Pagar R$ 15,15 com Pix" />
          <Button label="Baixar canhoto" variant="secondary" />
          <Button label="Encerrar carga" variant="outline" />
          <Button label="Excluir conta" variant="danger" />
          <Button label="Pagar R$ 15,15 com Pix" busy busyLabel="Gerando o Pix…" />
          <Button label="Ver carga" disabled />
        </Section>

        <Section title="Barra superior">
          <View style={{ borderRadius: radius.lg, overflow: "hidden" }}>
            <AppBar title="São Paulo → Curitiba" subtitle="K7PM 4QXR 9TWD" onBack={() => {}} />
          </View>
        </Section>

        <Section title="Totem">
          <Totem
            title="A caminho de Curitiba"
            aside="posição de 17:02"
            items={[
              { value: "152 km", label: "faltam" },
              { value: "18:40", label: "previsão" },
              { value: "94%", label: "cobertura" },
            ]}
            footnote="BR-116, km 412 · endereços travados desde o início do rastreio"
          />
          <Totem
            title="Parado desde 21:40"
            aside="último sinal 21:50"
            items={[
              { value: "118 km", label: "faltam" },
              { value: "—", label: "previsão", quiet: true },
              { value: "91%", label: "cobertura" },
            ]}
            placement="standalone"
          />
          <Totem
            title="Disponível para saque"
            items={[{ value: "R$ 7,00", label: "R$ 7,00 em espera · libera 24/12" }]}
            footnote="Saque mínimo de R$ 7,00"
            placement="standalone"
            large
          />
          <View
            style={{
              backgroundColor: colors.chrome,
              padding: spacing.md,
              borderRadius: radius.xl,
              gap: spacing.sm,
            }}
          >
            <Text style={[type.callout, { color: colors.onChrome, fontWeight: "700" }]}>
              Código da carga
            </Text>
            <CodeChips code="k7pm4qxr9twd" tone="chrome" />
          </View>
        </Section>

        <Section title="Etapas e código">
          <Card>
            <StepBar done={0} running />
            <StepBar done={2} running />
            <StepBar done={3} />
            <StepBar done={4} />
          </Card>
          <CodeChips code="K7PM 4QXR 9TWD" />
          <View
            style={{
              backgroundColor: colors.chrome,
              padding: spacing.md,
              borderRadius: radius.xl,
              gap: spacing.sm,
            }}
          >
            <CodeInput
              value={code}
              onChangeText={setCode}
              onSubmit={() => {}}
              buttonLabel="Ver carga"
            />
          </View>
          <Button label="Abrir diálogo" variant="outline" onPress={() => setDialogOpen(true)} />
          <Dialog
            visible={dialogOpen}
            title="Desistir da carga?"
            message="Você sai desta carga e não recebe nada por ela. O embarcador recebe um código novo para outro motorista."
            confirmLabel="Confirmar desistência"
            destructive
            onConfirm={() => setDialogOpen(false)}
            onCancel={() => setDialogOpen(false)}
          />
        </Section>

        <Section title="Rota">
          <View
            style={{
              height: 220,
              borderRadius: radius.xl,
              overflow: "hidden",
              backgroundColor: colors.chrome,
            }}
          >
            <RouteStrip
              pickup={{ lat: -23.55, lng: -46.63 }}
              dropoff={{ lat: -25.43, lng: -49.27 }}
              truck={{ lat: -24.5, lng: -48 }}
              path={[
                { lat: -23.55, lng: -46.63 },
                { lat: -24.1, lng: -47.4 },
                { lat: -24.5, lng: -48 },
              ]}
            />
          </View>
        </Section>

        <Section title="Filtros">
          <FilterChips
            label="Filtrar cargas"
            options={DEMO_FILTERS}
            value={filter}
            onChange={setFilter}
          />
        </Section>

        <Section title="Lista">
          <Card padded={false}>
            <ListRow
              code="K7PM 4QXR 9TWD"
              title="São Paulo → Curitiba"
              detail="Ricardo · em rastreio"
              figure="152 km"
              figureNote="18:40"
              selected
              onPress={() => {}}
            />
            <ListRow
              code="B2NX 8HQA 3LUE"
              title="Jundiaí → Sorocaba"
              detail="Anderson · sem sinal desde 14:10"
              figure="62 km"
              figureNote="sem sinal"
              quiet
              divided
              onPress={() => {}}
            />
            <ListRow
              title="Corrigir endereços"
              detail="2 correções restantes, antes do rastreio"
              action="Editar"
              divided
              onPress={() => {}}
            />
          </Card>
        </Section>

        <Section title="Avisos">
          <Notice message="Sem sinal desde 21:40. É normal na estrada; os pontos chegam quando a internet voltar." />
          <Notice message="Entrega comprovada às 21:48, a 0,4 km do destino." tone="success" />
          <Notice message="Código não encontrado. Confira as 12 letras e números." tone="error" />
        </Section>

        <Section title="Marcadores de estado">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            <Chip label="Pendente" tone="pending" />
            <Chip label="Confirmado" tone="ok" />
            <Chip label="Em rastreio" tone="live" />
          </View>
        </Section>

        <Section title="Painel sobre o mapa">
          <View
            style={{
              height: 420,
              borderRadius: radius.xl,
              overflow: "hidden",
              backgroundColor: palette.line,
            }}
          >
            <Panel
              maxHeight="78%"
              header={
                <Totem
                  title="Vá até a coleta"
                  items={[
                    { value: "3,2 km", label: "até a coleta" },
                    { value: "500 m", label: "liga sozinho" },
                    { value: "96 h", label: "prazo máximo" },
                  ]}
                  footnote="Até lá o app não usa o GPS o tempo todo"
                />
              }
            >
              <StepBar done={2} running />
              <Button label="Iniciar rastreio agora" />
              <Button label="Desistir da carga" variant="outline" />
            </Panel>
          </View>
        </Section>

        <Section title="Abas">
          <View style={{ borderRadius: radius.lg, overflow: "hidden" }}>
            <TabBar>
              {DEMO_TABS.map((item, index) => (
                <TabBarButton
                  key={item.label}
                  icon={item.icon}
                  label={item.label}
                  isFocused={tab === index}
                  onPress={() => setTab(index)}
                />
              ))}
            </TabBar>
          </View>
        </Section>
      </ScrollView>
    </View>
  );
}
