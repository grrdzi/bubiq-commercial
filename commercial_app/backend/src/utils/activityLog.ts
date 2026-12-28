import prisma from '../config/prisma';

type ActivityLogInput = {
  user_id?: number | null;
  action: string;
  description?: string | null;
  reference_type?: string | null;
  reference_id?: number | null;
};

export const createActivityLog = async ({
  user_id,
  action,
  description,
  reference_type,
  reference_id,
}: ActivityLogInput) => {
  await prisma.activity_logs.create({
    data: {
      user_id: user_id || null,
      action,
      description: description || null,
      reference_type: reference_type || null,
      reference_id: reference_id || null,
    },
  });
};