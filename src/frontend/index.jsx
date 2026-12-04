import React, { useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Lozenge, SectionMessage, Spinner, Stack, Text, Strong
} from '@forge/react';
import { invoke } from '@forge/bridge';

function Sidebar() {
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState(false);

  async function suggest() {
    if (pending) return;
    setPending(true);
    setResult(null);
    try {
      setResult(await invoke('suggest'));
    } catch {
      setResult({
        status: 'error', label: 'Could not run the assistant',
        detail: 'Refresh after authorizing the app. If it persists, check Forge logs.'
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Stack space="space.150">
      <Text>Synthetic demo · Read only</Text>
      <Button appearance="primary" onClick={suggest} isDisabled={pending}>Suggest next step</Button>
      {pending && <Spinner label="Checking ticket and version evidence" />}
      {result && <>
        {result.issueKey && <Text>{result.issueKey}</Text>}
        {result.mode && <Lozenge>{result.mode}</Lozenge>}
        <SectionMessage title={result.label} appearance={result.status === 'error' ? 'error' : 'information'}>
          {result.action && <Text><Strong>{result.action}</Strong></Text>}
          {!result.modelRationale && <Text>{result.detail}</Text>}
        </SectionMessage>
        {result.modelRationale && <>
          <Heading size="small">Why this applies</Heading>
          <Text>{result.modelRationale}</Text>
        </>}
        {result.evidence?.length > 0 && <>
          <Heading size="small">Evidence</Heading>
          {result.evidence.map(source => (
            <Text key={source.id}><Strong>{source.kind}: {source.label}.</Strong> {source.text}</Text>
          ))}
          <Text>Review the suggestion before using Jira’s reply box. Nothing was posted.</Text>
        </>}
      </>}
    </Stack>
  );
}

ForgeReconciler.render(<Sidebar />);
