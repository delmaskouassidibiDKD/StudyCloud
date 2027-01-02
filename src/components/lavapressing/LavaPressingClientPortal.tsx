import React from 'react';
// @ts-ignore — module JS restauré à l'identique depuis la version production validée (pressing.dkd-technologies.com)
import { LavaPressingClientPortal as LavaPressingClientPortalCore } from './LavaPressingClientPortalCore.js';

export interface LavaPressingClientPortalProps {
  slug?: string;
  activationToken?: string;
  previewMode?: string;
  previewToken?: string;
  ssoHandoffToken?: string;
}

const PortalCore = LavaPressingClientPortalCore as React.ComponentType<LavaPressingClientPortalProps>;

export const LavaPressingClientPortal: React.FC<LavaPressingClientPortalProps> = (props) => {
  return <PortalCore {...props} slug={props.slug ?? ''} />;
};
